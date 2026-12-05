// Revisa la carta que manda el panel antes de guardarla.
const CLAVES_PRODUCTO = ["id", "categoria", "nombre", "descripcion", "precio", "disponible", "variantes", "armable", "nombrePedido", "admiteAgregados", "variedades", "imagen"];
const CLAVES_VARIANTE = ["id", "piezas", "precio", "disponible"];
const CLAVES_VARIEDAD = ["id", "tipo", "nombre", "descripcion", "disponible"];

const esId = (v) => typeof v === "string" && /^[a-z0-9-]{1,80}$/.test(v);
const esTexto = (v, max) => typeof v === "string" && v.length <= max;
const esNombre = (v) => esTexto(v, 120) && v.trim() !== "";
// 0 o vacío es "todavía sin precio": se guarda igual y la carta no deja pedirlo.
const esPrecio = (v) => v === undefined || v === null || (Number.isInteger(v) && v >= 0 && v <= 10000000);
const soloClaves = (o, claves) => !!o && typeof o === "object" && Object.keys(o).every((k) => claves.includes(k));

// Devuelve la lista de errores (vacía si la carta se puede guardar).
function validarCarta(nueva, actual) {
  if (!nueva || !Array.isArray(nueva.productos) || !Array.isArray(nueva.variedadesCombinado)) {
    return ["La carta llegó incompleta."];
  }
  const errores = [];
  const categorias = actual.categorias.map((c) => c.id);
  const ids = new Set();
  const usar = (id, quien) => {
    if (!esId(id) || ids.has(id)) errores.push(quien + ": identificador inválido o repetido.");
    ids.add(id);
  };

  for (const p of nueva.productos) {
    const quien = (p && p.nombre) || "Un plato sin nombre";
    if (!soloClaves(p, CLAVES_PRODUCTO)) { errores.push(quien + ": tiene datos que no corresponden."); continue; }
    usar(p.id, quien);
    if (!esTexto(p.nombre, 120)) errores.push(quien + ": nombre inválido o muy largo.");
    if (!categorias.includes(p.categoria)) errores.push(quien + ": categoría inexistente.");
    if (!esTexto(p.descripcion, 600)) errores.push(quien + ": descripción inválida o muy larga.");
    if (typeof p.disponible !== "boolean") errores.push(quien + ": falta indicar si está disponible.");
    if (p.variantes !== undefined) {
      if (!Array.isArray(p.variantes) || !p.variantes.length) { errores.push(quien + ": necesita al menos un tamaño."); continue; }
      for (const v of p.variantes) {
        if (!soloClaves(v, CLAVES_VARIANTE)) { errores.push(quien + ": tamaño inválido."); continue; }
        usar(v.id, quien);
        if (!Number.isInteger(v.piezas) || v.piezas <= 0) errores.push(quien + ": cantidad de piezas inválida.");
        if (!esPrecio(v.precio)) errores.push(quien + ": precio inválido.");
        if (typeof v.disponible !== "boolean") errores.push(quien + ": tamaño inválido.");
      }
    } else if (!esPrecio(p.precio)) {
      errores.push(quien + ": precio inválido.");
    }
    if (p.armable && !p.variantes) errores.push(quien + ": un combinado armable necesita tamaños.");
  }

  for (const v of nueva.variedadesCombinado) {
    const quien = (v && v.nombre) || "Una variedad sin nombre";
    if (!soloClaves(v, CLAVES_VARIEDAD)) { errores.push(quien + ": tiene datos que no corresponden."); continue; }
    usar(v.id, quien);
    if (!esTexto(v.nombre, 120) || !esNombre(v.tipo) || !esTexto(v.descripcion, 600) || typeof v.disponible !== "boolean") {
      errores.push(quien + ": datos inválidos.");
    }
  }

  // El panel crea y modifica; no borra (para sacar algo de la venta se pausa).
  const faltan = actual.productos.concat(actual.variedadesCombinado || []).filter((p) => !ids.has(p.id));
  if (faltan.length) errores.push("No se pueden borrar platos (faltan: " + faltan.map((p) => p.nombre).join(", ") + ").");

  return errores;
}

module.exports = { validarCarta };
