// Prueba la API del panel de punta a punta, con una clave de mentira y una carpeta temporal.
const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { crearServidor } = require("../server");

(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "teppan-"));
  const servidores = [];
  const levantar = async (env) => {
    const s = crearServidor(env);
    servidores.push(s);
    await new Promise((r) => s.listen(0, "127.0.0.1", r));
    return "http://127.0.0.1:" + s.address().port;
  };
  const base = await levantar({ ADMIN_PASSWORD: "clave-de-prueba", DATA_DIR: dir });
  let token = "";
  const pedir = async (url, metodo, cuerpo, raiz = base) => {
    const r = await fetch(raiz + url, { method: metodo || "GET", body: cuerpo && JSON.stringify(cuerpo), headers: { Authorization: "Bearer " + token } });
    const texto = await r.text();
    let datos; try { datos = JSON.parse(texto); } catch (e) { datos = texto; }
    return { estado: r.status, datos };
  };
  const login = (clave, raiz) => pedir("/api/admin/login", "POST", { usuario: "ADMIN-TEPPAN", clave }, raiz);

  try {
    assert.strictEqual((await pedir("/api/admin/menu")).estado, 401);
    assert.strictEqual((await login("mala")).estado, 401);
    assert.strictEqual((await pedir("/data/menu.json")).estado, 404);
    token = (await login("clave-de-prueba")).datos.token;
    const { menu, version } = (await pedir("/api/admin/menu")).datos;
    const guardar = (m, v) => pedir("/api/admin/menu", "PUT", { menu: m, version: v });

    const copia = () => JSON.parse(JSON.stringify(menu));
    const sinUno = copia(); sinUno.productos.pop();
    assert.strictEqual((await guardar(sinUno, version)).estado, 400);
    const mal = copia(); mal.productos[0].precio = -1;
    assert.strictEqual((await guardar(mal, version)).estado, 400);

    const bien = copia();
    bien.productos[0].precio = 12345;
    bien.productos.push({ id: "plato-nuevo", categoria: "rolls", nombre: "Nuevo", descripcion: "", precio: 100, disponible: true });
    assert.strictEqual((await guardar(bien, version)).estado, 200);
    const publica = (await pedir("/menu.json")).datos;
    assert.strictEqual(publica.productos[0].precio, 12345);
    assert.ok(publica.productos.some((p) => p.id === "plato-nuevo"));
    assert.strictEqual((await guardar(bien, version)).estado, 409);

    // Con datos faltantes se guarda igual.
    const incompleta = JSON.parse(JSON.stringify(bien));
    incompleta.productos.push({ id: "plato-a-medias", categoria: "rolls", nombre: "", descripcion: "", precio: 0, disponible: true });
    incompleta.productos.push({ id: "plato-sin-precio", categoria: "rolls", nombre: "SPF", descripcion: "", precio: 0, disponible: true });
    const actual = (await pedir("/api/admin/menu")).datos.version;
    assert.strictEqual((await guardar(incompleta, actual)).estado, 200);

    for (let i = 0; i < 10; i++) await login("mala");
    assert.strictEqual((await login("clave-de-prueba")).estado, 429);

    assert.strictEqual((await login("x", await levantar({}))).estado, 503);
    const sinVolume = await levantar({ ADMIN_PASSWORD: "clave-de-prueba", RAILWAY_ENVIRONMENT: "production" });
    token = (await login("clave-de-prueba", sinVolume)).datos.token;
    assert.strictEqual((await pedir("/api/admin/menu", "PUT", {}, sinVolume)).estado, 503);
    console.log("Panel de dueños: OK");
  } finally {
    servidores.forEach((s) => { s.closeAllConnections(); s.close(); });
    fs.rmSync(dir, { recursive: true, force: true });
  }
})().catch((e) => { console.error(e); process.exit(1); });
