// Servidor mínimo, sin dependencias. Local: `npm start`. En Railway usa la variable PORT.
// Sirve el sitio y, para los dueños, la API del panel (admin.html).
const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { validarCarta } = require("./lib/validar-carta");

const ROOT = __dirname;
const PORT = process.env.PORT || 3000;
const TIPOS = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".ico": "image/x-icon"
};
// Solo se sirven estas carpetas/archivos (no server.js, package.json, data/, etc.)
const PERMITIDOS = /^\/(index\.html|admin\.html|config\.js|menu\.json|css\/[\w.-]+|js\/[\w.-]+|img\/[\w.-]+)$/;

const SESION_MS = 8 * 60 * 60 * 1000;
const VENTANA_INTENTOS_MS = 15 * 60 * 1000;
const MAX_INTENTOS = 10;
const MAX_CUERPO = 1024 * 1024;

function crearServidor(env = process.env) {
  const usuario = env.ADMIN_USER || "ADMIN-TEPPAN";
  const clave = env.ADMIN_PASSWORD || ""; // nunca en el código: el repo es público
  // En Railway el disco se borra en cada deploy: solo se puede guardar si hay un Volume.
  const dirDatos = env.DATA_DIR || env.RAILWAY_VOLUME_MOUNT_PATH ||
    (env.RAILWAY_ENVIRONMENT ? null : path.join(ROOT, "data"));
  const cartaGuardada = dirDatos && path.join(dirDatos, "menu.json");

  const sesiones = new Map(); // token → vencimiento
  const intentos = new Map(); // ip → { n, desde }

  const rutaCarta = () =>
    cartaGuardada && fs.existsSync(cartaGuardada) ? cartaGuardada : path.join(ROOT, "menu.json");

  function leerCarta() {
    const texto = fs.readFileSync(rutaCarta(), "utf8");
    return { menu: JSON.parse(texto), version: crypto.createHash("sha1").update(texto).digest("hex") };
  }

  function guardarCarta(menu) {
    fs.mkdirSync(dirDatos, { recursive: true });
    if (fs.existsSync(cartaGuardada)) fs.copyFileSync(cartaGuardada, cartaGuardada + ".anterior");
    // Se escribe aparte y se renombra, así nunca queda una carta a medio guardar.
    fs.writeFileSync(cartaGuardada + ".tmp", JSON.stringify(menu, null, 2) + "\n");
    fs.renameSync(cartaGuardada + ".tmp", cartaGuardada);
  }

  function json(res, estado, cuerpo) {
    res.writeHead(estado, { "Content-Type": TIPOS[".json"], "Cache-Control": "no-store" });
    res.end(JSON.stringify(cuerpo));
  }

  function leerCuerpo(req) {
    return new Promise((resolve, reject) => {
      const partes = [];
      let largo = 0;
      req.on("data", (d) => {
        largo += d.length;
        if (largo <= MAX_CUERPO) partes.push(d);
      });
      req.on("end", () => {
        if (largo > MAX_CUERPO) return reject(new Error("Demasiado grande"));
        try { resolve(JSON.parse(Buffer.concat(partes).toString("utf8"))); }
        catch (e) { reject(e); }
      });
      req.on("error", reject);
    });
  }

  // Comparación en tiempo constante (se comparan los hashes, que miden siempre lo mismo).
  const igual = (a, b) => crypto.timingSafeEqual(
    crypto.createHash("sha256").update(String(a)).digest(),
    crypto.createHash("sha256").update(String(b)).digest()
  );

  function sesionValida(req) {
    const token = String(req.headers.authorization || "").replace(/^Bearer /, "");
    return (sesiones.get(token) || 0) > Date.now();
  }

  async function api(req, res, url) {
    if (!clave) return json(res, 503, { error: "El panel no está activado: falta la variable ADMIN_PASSWORD en el servidor." });

    if (url === "/api/admin/login" && req.method === "POST") {
      // El proxy de Railway agrega la IP real al final de x-forwarded-for.
      const ip = String(req.headers["x-forwarded-for"] || req.socket.remoteAddress).split(",").pop().trim();
      let reg = intentos.get(ip);
      if (!reg || Date.now() - reg.desde > VENTANA_INTENTOS_MS) reg = { n: 0, desde: Date.now() };
      if (reg.n >= MAX_INTENTOS) return json(res, 429, { error: "Demasiados intentos. Esperá 15 minutos." });
      const datos = (await leerCuerpo(req)) || {};
      const okUsuario = igual(datos.usuario, usuario);
      const okClave = igual(datos.clave, clave);
      if (!okUsuario || !okClave) {
        reg.n++;
        intentos.set(ip, reg);
        return json(res, 401, { error: "Usuario o contraseña incorrectos." });
      }
      intentos.delete(ip);
      const token = crypto.randomBytes(32).toString("hex");
      sesiones.set(token, Date.now() + SESION_MS);
      return json(res, 200, { token });
    }

    if (!sesionValida(req)) return json(res, 401, { error: "Tu sesión venció. Volvé a entrar." });

    if (url === "/api/admin/menu" && req.method === "GET") {
      return json(res, 200, { ...leerCarta(), puedeGuardar: !!dirDatos });
    }

    if (url === "/api/admin/menu" && req.method === "PUT") {
      if (!dirDatos) return json(res, 503, { error: "No se puede guardar: falta agregar un Volume en Railway." });
      const datos = (await leerCuerpo(req)) || {};
      const actual = leerCarta();
      if (datos.version !== actual.version) {
        return json(res, 409, { error: "La carta cambió desde que la abriste. Recargá la página y repetí los cambios." });
      }
      const errores = validarCarta(datos.menu, actual.menu);
      if (errores.length) return json(res, 400, { error: errores[0] });
      guardarCarta({ ...actual.menu, productos: datos.menu.productos, variedadesCombinado: datos.menu.variedadesCombinado });
      return json(res, 200, { version: leerCarta().version });
    }

    return json(res, 404, { error: "No encontrado" });
  }

  function noEncontrado(res) {
    res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("No encontrado");
  }

  return http.createServer((req, res) => {
    let url;
    try { url = decodeURIComponent(req.url.split("?")[0]); }
    catch (e) { return noEncontrado(res); }

    if (url.startsWith("/api/")) {
      return api(req, res, url).catch((e) => {
        console.error(e.message);
        if (!res.headersSent) json(res, 400, { error: "No se pudo procesar el pedido." });
      });
    }

    if (url === "/") url = "/index.html";
    if (!PERMITIDOS.test(url)) return noEncontrado(res);
    const archivo = url === "/menu.json" ? rutaCarta() : path.join(ROOT, url);
    fs.readFile(archivo, (err, data) => {
      if (err) return noEncontrado(res);
      const ext = path.extname(archivo).toLowerCase();
      // Sin caché: el sitio es chico y así los cambios de precios, config o estilos se ven al instante.
      res.writeHead(200, {
        "Content-Type": TIPOS[ext] || "application/octet-stream",
        "Cache-Control": "no-cache"
      });
      res.end(data);
    });
  });
}

module.exports = { crearServidor };

if (require.main === module) {
  crearServidor().listen(PORT, () => console.log(`Teppan corriendo en http://localhost:${PORT}`));
}
