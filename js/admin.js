// Panel de los dueños: crear y editar platos, descripciones y precios.
// La contraseña la verifica el servidor (server.js); acá no hay ninguna clave.
(function () {
  "use strict";

  var $ = function (id) { return document.getElementById(id); };
  var token = sessionStorage.getItem("teppan-admin");
  var menu = null, version = null, puedeGuardar = true, cambios = false;
  var guardados = new Set(); // ids que ya están en el servidor

  // Crea un elemento. Los textos van como texto plano, nunca como HTML.
  function el(tag, props) {
    var e = document.createElement(tag);
    Object.assign(e, props || {});
    for (var i = 2; i < arguments.length; i++) if (arguments[i]) e.append(arguments[i]);
    return e;
  }

  function api(metodo, ruta, cuerpo) {
    return fetch("api/admin/" + ruta, {
      method: metodo,
      headers: Object.assign({ "Content-Type": "application/json" }, token ? { Authorization: "Bearer " + token } : {}),
      body: cuerpo ? JSON.stringify(cuerpo) : undefined
    }).then(function (r) {
      return r.json().catch(function () {
        throw new Error("El panel necesita el servidor (Railway o `npm start`).");
      }).then(function (datos) {
        if (!r.ok) throw Object.assign(new Error(datos.error), { estado: r.status });
        return datos;
      });
    });
  }

  function mostrarLogin(mensaje) {
    token = null;
    sessionStorage.removeItem("teppan-admin");
    $("login").hidden = false;
    $("panel").hidden = $("barra").hidden = true;
    $("login-error").textContent = mensaje || "";
  }

  function estado(texto, esError) {
    $("estado-guardado").textContent = texto;
    $("estado-guardado").className = esError ? "error" : "";
  }

  function marcarCambio() {
    cambios = true;
    $("guardar").disabled = !puedeGuardar;
    estado("Hay cambios sin guardar");
  }

  function cargar() {
    return api("GET", "menu").then(function (d) {
      menu = d.menu;
      version = d.version;
      puedeGuardar = d.puedeGuardar;
      cambios = false;
      recordarGuardados(menu);
      $("login").hidden = true;
      $("panel").hidden = $("barra").hidden = false;
      $("panel-aviso").hidden = puedeGuardar;
      $("panel-aviso").textContent = "No se puede guardar todavía: falta agregar un Volume en Railway (ver README).";
      $("guardar").disabled = true;
      estado("");
      pintar();
    });
  }

  // ---------- Formularios ----------

  var contador = 0;
  function campo(etiqueta, input) {
    input.id = "f" + (++contador);
    input.classList.add("input");
    return el("div", { className: "campo" }, el("label", { htmlFor: input.id, textContent: etiqueta }), input);
  }

  function campoTexto(etiqueta, obj, clave, alCambiar, largo) {
    var input = el(largo ? "textarea" : "input", { value: obj[clave] || "", maxLength: largo ? 600 : 120 });
    input.addEventListener("input", function () {
      var antes = obj[clave];
      obj[clave] = input.value;
      if (alCambiar) alCambiar(antes);
      marcarCambio();
    });
    return campo(etiqueta, input);
  }

  function campoPrecio(etiqueta, obj) {
    var input = el("input", { type: "number", min: 1, step: 1, inputMode: "numeric", value: obj.precio || "" });
    input.addEventListener("input", function () {
      obj.precio = Number(input.value);
      marcarCambio();
    });
    return campo(etiqueta, input);
  }

  function disponible(obj, etiqueta) {
    var input = el("input", { type: "checkbox", checked: obj.disponible !== false });
    input.addEventListener("change", function () {
      obj.disponible = input.checked;
      marcarCambio();
    });
    return el("label", { className: "check" }, input, el("span", { textContent: etiqueta || "Disponible" }));
  }

  var precio = function (n) { return n ? "$" + Number(n).toLocaleString("es-AR") : "sin precio"; };

  function ficha(p, abierta) {
    var titulo = el("strong");
    var resumen = el("span");
    var refrescar = function () {
      titulo.textContent = p.nombre || "Plato nuevo";
      var base = p.variantes ? "por tamaño" : p.tipo ? p.tipo : precio(p.precio);
      resumen.textContent = (p.disponible === false ? "Pausado · " : "") + base;
    };
    var campos = el("div", { className: "campos" },
      campoTexto("Nombre", p, "nombre", function (antes) {
        // "Hamburguesa Milán" en el mensaje de WhatsApp sigue al nombre nuevo.
        if (p.nombrePedido && antes && p.nombrePedido.endsWith(antes)) {
          p.nombrePedido = p.nombrePedido.slice(0, -antes.length) + p.nombre;
        }
      }),
      campoTexto("Descripción", p, "descripcion", null, true));

    if (p.variantes) {
      p.variantes.forEach(function (v) {
        campos.append(el("div", { className: "admin-tamanio" },
          campoPrecio("Precio " + v.piezas + " piezas", v), disponible(v, "A la venta")));
      });
    } else if (!p.tipo) {
      campos.append(campoPrecio("Precio (en pesos, sin puntos)", p));
    }
    campos.append(disponible(p));

    var d = el("details", { className: "admin-item", open: !!abierta },
      el("summary", {}, titulo, resumen), campos);
    d.addEventListener("input", refrescar);
    d.addEventListener("change", refrescar);
    refrescar();
    return d;
  }

  // ---------- Platos nuevos ----------

  function nuevoId() {
    return "plato-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 6);
  }

  function nuevoPlato(categoria) {
    var p = { id: nuevoId(), categoria: categoria, nombre: "", descripcion: "", disponible: true };
    var hermanos = menu.productos.filter(function (x) { return x.categoria === categoria; });
    if (hermanos.length && hermanos.every(function (x) { return x.variantes; })) {
      // Combinados: mismos tamaños que los demás, con el precio a completar.
      p.variantes = hermanos[0].variantes.map(function (v) {
        return { id: p.id + "-" + v.piezas, piezas: v.piezas, precio: 0, disponible: true };
      });
    } else {
      p.precio = 0;
    }
    // Hereda los agregados de la categoría (por ejemplo, el medallón extra en hamburguesas).
    var agregados = hermanos[0] && hermanos[0].admiteAgregados;
    if (agregados && hermanos.every(function (x) { return x.admiteAgregados === agregados; })) p.admiteAgregados = agregados;
    return p;
  }

  // El nombre del mensaje ("Hamburguesa X", "Burrito X") se completa al guardar.
  function completarNombresPedido() {
    menu.productos.forEach(function (p) {
      if (!p.nombre || p.nombrePedido || p.id.indexOf("plato-") !== 0) return;
      var h = menu.productos.find(function (x) {
        return x !== p && x.categoria === p.categoria && x.nombrePedido && x.nombrePedido.endsWith(" " + x.nombre);
      });
      if (h) p.nombrePedido = h.nombrePedido.slice(0, -h.nombre.length) + p.nombre;
    });
  }

  // ---------- Datos incompletos ----------

  function recordarGuardados(carta) {
    guardados = new Set(carta.productos.concat(carta.variedadesCombinado).map(function (p) { return p.id; }));
  }

  // Un "+ Agregar" que quedó totalmente vacío no se manda (sigue en pantalla por si se completa).
  function sinVacios() {
    var conDatos = function (p) {
      return guardados.has(p.id) || (p.nombre || "").trim() || (p.descripcion || "").trim() || p.precio > 0 ||
        (p.variantes || []).some(function (v) { return v.precio > 0; });
    };
    return Object.assign({}, menu, {
      productos: menu.productos.filter(conDatos),
      variedadesCombinado: menu.variedadesCombinado.filter(conDatos)
    });
  }

  // Avisa qué quedó a medias, sin frenar el guardado.
  function pendientes(carta) {
    var avisos = [];
    carta.productos.concat(carta.variedadesCombinado).forEach(function (p) {
      var esPieza = !!p.tipo;
      var sinPrecio = !esPieza && (p.variantes || [p]).some(function (x) { return !(x.precio > 0); });
      if (!(p.nombre || "").trim()) avisos.push("hay un plato sin nombre (no se muestra)");
      else if (sinPrecio) avisos.push("falta precio en " + p.nombre + " (no se puede pedir)");
    });
    return avisos;
  }

  // ---------- Lista ----------

  function seccion(titulo, items, alCrear) {
    var s = el("section", { className: "admin-cat" }, el("h2", { textContent: titulo }));
    items.forEach(function (p) { s.append(ficha(p)); });
    var boton = el("button", { type: "button", className: "btn btn-ghost", textContent: "+ Agregar" });
    boton.addEventListener("click", function () {
      var d = ficha(alCrear(), true);
      s.insertBefore(d, boton);
      marcarCambio();
      d.querySelector("input").focus();
    });
    s.append(boton);
    return s;
  }

  function pintar() {
    $("filtro").value = "";
    $("lista").replaceChildren();
    menu.categorias.forEach(function (c) {
      $("lista").append(seccion(c.nombre, menu.productos.filter(function (p) { return p.categoria === c.id; }), function () {
        var p = nuevoPlato(c.id);
        menu.productos.push(p);
        return p;
      }));
    });

    var tipos = [];
    menu.variedadesCombinado.forEach(function (v) { if (tipos.indexOf(v.tipo) < 0) tipos.push(v.tipo); });
    tipos.forEach(function (tipo) {
      $("lista").append(seccion("Piezas para combinados: " + tipo, menu.variedadesCombinado.filter(function (v) { return v.tipo === tipo; }), function () {
        var v = { id: nuevoId(), tipo: tipo, nombre: "", descripcion: "", disponible: true };
        menu.variedadesCombinado.push(v);
        return v;
      }));
    });
  }

  var sinTildes = function (t) { return t.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, ""); };

  $("filtro").addEventListener("input", function (e) {
    e.stopPropagation();
    var q = sinTildes($("filtro").value.trim());
    document.querySelectorAll(".admin-cat").forEach(function (s) {
      var visibles = 0;
      s.querySelectorAll(".admin-item").forEach(function (d) {
        d.hidden = !!q && sinTildes(d.querySelector("strong").textContent).indexOf(q) < 0;
        if (!d.hidden) visibles++;
      });
      s.hidden = !!q && !visibles;
    });
  });

  // ---------- Acciones ----------

  $("login").addEventListener("submit", function (e) {
    e.preventDefault();
    $("login-error").textContent = "";
    api("POST", "login", { usuario: $("usuario").value.trim(), clave: $("clave").value })
      .then(function (d) {
        token = d.token;
        sessionStorage.setItem("teppan-admin", token);
        $("clave").value = "";
        return cargar();
      })
      .catch(function (err) { $("login-error").textContent = err.message; });
  });

  $("guardar").addEventListener("click", function () {
    completarNombresPedido();
    $("guardar").disabled = true;
    estado("Guardando…");
    var carta = sinVacios();
    api("PUT", "menu", { menu: carta, version: version })
      .then(function (d) {
        version = d.version;
        cambios = false;
        recordarGuardados(carta);
        var avisos = pendientes(carta);
        estado(avisos.length ? "Guardado. Ojo: " + avisos.join("; ") + "." : "Guardado. Ya se ve en la carta.");
      })
      .catch(function (err) {
        $("guardar").disabled = false;
        // Si venció la sesión no se recarga la lista: así no se pierde lo que se estaba editando.
        if (err.estado === 401) {
          $("login").hidden = false;
          $("login-error").textContent = "Tu sesión venció. Volver a entrar descarta los cambios sin guardar.";
          $("login").scrollIntoView();
        }
        estado(err.message, true);
      });
  });

  $("descargar").addEventListener("click", function () {
    var a = el("a", {
      href: URL.createObjectURL(new Blob([JSON.stringify(menu, null, 2)], { type: "application/json" })),
      download: "menu.json"
    });
    a.click();
    URL.revokeObjectURL(a.href);
  });

  $("salir").addEventListener("click", function () {
    if (cambios && !window.confirm("Hay cambios sin guardar. ¿Salir igual?")) return;
    cambios = false;
    mostrarLogin();
  });

  window.addEventListener("beforeunload", function (e) {
    if (cambios) { e.preventDefault(); e.returnValue = ""; }
  });

  if (token) cargar().catch(function (err) { mostrarLogin(err.message); });
})();
