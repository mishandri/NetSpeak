/* Окно локального сервера: следит за журналом и управляет процессом. */

"use strict";

const $ = (id) => document.getElementById(id);

const ui = {
  running: true,
  port: 0,
  url: "",
  host: "",
};

let ready = false;
// поле порта не перетираем, пока человек его правит
let portDirty = false;

function onReady() {
  if (ready) return;
  const api = window.pywebview && window.pywebview.api;
  if (!api || !api.get_state) {
    setTimeout(onReady, 150);
    return;
  }
  ready = true;
  api.get_state().then(function (s) {
    apply_state(s);
    poll();          // дальше журнал обновляется сам
  }).catch(show_fatal);
}

function api() {
  return window.pywebview && window.pywebview.api;
}

function show_fatal(e) {
  $("err").hidden = false;
  $("err").textContent = "Связь с программой потеряна: " +
    String(e && e.message ? e.message : e);
}

/** Показать адрес, по которому подключаются остальные. */
window.set_addr = function (host, port) {
  ui.host = host;
  ui.port = Number(port) || ui.port;
  ui.url = "http://127.0.0.1:" + Math.max(1, ui.port - 1) + "/";
  $("addrLine").textContent =
    "Другие подключаются по адресу:  https://" + host + ":" + port;
};

/** Показать поле порта и беду с ним: занят — пишем прямо в окне. */
window.set_port_state = function (port, busy, error) {
  if (port) {
    ui.port = Number(port);
    if (!portDirty && document.activeElement !== $("portIn")) {
      $("portIn").value = String(ui.port);
    }
  }
  const box = $("portErr");
  if (error) {
    box.hidden = false;
    box.textContent = error;
  } else if (!portDirty) {
    // пока человек правит поле, не стираем его подсказку об ошибке
    box.hidden = true;
    box.textContent = "";
  }
  if (busy && !ui.running) {
    $("dot").className = "dot is-wait";
    $("stateText").textContent = "Порт занят";
  }
};

function apply_state(s) {
  ui.port = s.port;
  ui.url = s.url;
  ui.host = s.host;
  ui.running = s.running;
  portDirty = false;
  window.set_addr(s.host, s.port);
  window.set_state(s.running, s.startedAt ? "запущен в " + s.startedAt : "");
  window.set_port_state(s.port, s.portBusy, s.portError);
  $("btnRestart").disabled = !s.running && !s.canStart;
  show_update(s.update);
}

/** Показать, что новая версия уже скачана и ждёт перезапуска. */
function show_update(u) {
  const line = $("updLine");
  if (!u || !u.pending) {
    line.hidden = true;
    return;
  }
  line.hidden = false;
  line.textContent = "Обновление " + (u.from || "?") + " → " + (u.to || "?") +
    " скачано. Сервер сам перезапустится с ним в 3:00 ночи — или нажмите" +
    " «Перезапустить».";
}

window.set_state = function (running, note) {
  ui.running = !!running;
  $("dot").className = "dot" + (running ? "" : " is-off");
  $("stateText").textContent = running ? "Работает" : "Остановлен";
  $("btnStop").disabled = !running;
  $("btnStop").textContent = running ? "Остановить" : "Запустить снова";
  $("btnRestart").disabled = false;
  if (note !== undefined) $("since").textContent = note;
};

window.log_text = function (text) {
  const box = $("logBox");
  // не трогаем содержимое, если не изменилось: иначе текст дёргается
  // и теряется выделение, если пользователь что-то ищал глазами
  if (box.textContent === text) return;
  const atBottom = box.scrollTop + box.clientHeight >= box.scrollHeight - 24;
  box.textContent = text;
  if (atBottom) box.scrollTop = box.scrollHeight;
};

window.log_append = function (line) {
  const box = $("logBox");
  box.textContent += line + "\n";
  box.scrollTop = box.scrollHeight;
};

/* Журнал живой: сервер дописывает в файл уже после открытия окна, поэтому
   один раз при загрузке показывал бы пустоту. Спрашиваем сами — так заодно
   видно, если сервер упал: точка гаснет, кнопка снова «Запустить снова». */
function poll() {
  if (!ready) return;
  api().poll().then(function (s) {
    if (!ready) return;
    if (s.port && Number(s.port) !== ui.port) {
      window.set_addr(ui.host, s.port);
    }
    window.set_state(s.running, s.startedAt ? "запущен в " + s.startedAt : "");
    window.set_port_state(s.port, s.portBusy, s.portError);
    window.log_text(s.log);
    show_update(s.update);
  }).catch(function () {
    /* окно закрывается — молча заканчиваем опрос */
    ready = false;
  }).finally(function () {
    setTimeout(poll, 2000);
  });
}

$("btnBrowser").onclick = () => api().open_browser();
$("btnStop").onclick = () => api().toggle_server();
$("btnRestart").onclick = () => api().restart_server();

$("portIn").addEventListener("input", () => { portDirty = true; });
$("portIn").onkeydown = (e) => { if (e.key === "Enter") $("btnPort").click(); };

$("btnPort").onclick = async () => {
  const value = Number($("portIn").value);
  const box = $("portErr");
  if (!Number.isInteger(value) || value < 2 || value > 65535) {
    box.hidden = false;
    box.textContent = "Порт должен быть числом от 2 до 65535";
    return;
  }
  const btn = $("btnPort");
  const was = btn.textContent;
  btn.disabled = true;
  btn.textContent = "Меняю…";
  try {
    const r = await api().set_port(value);
    if (r && r.ok) {
      portDirty = false;
      $("portIn").value = String(r.port || value);
      box.hidden = true;
      box.textContent = "";
    } else {
      box.hidden = false;
      box.textContent = (r && r.error) || "Не получилось сменить порт";
    }
  } catch (e) {
    box.hidden = false;
    box.textContent = "Не получилось сменить порт: " + e;
  } finally {
    btn.disabled = false;
    btn.textContent = was;
  }
};

/**
 * Разрешить входящие подключения.
 *
 * Правила брандмауэра меняет только тот, у кого есть права, — поэтому
 * при нехватке прав говорим об этом прямо и подсказываем, что делать, а не
 * молчим. Иначе человек нажмёт, ничего не заметит и решит, что не помогло.
 */
$("btnFirewall").onclick = async () => {
  const btn = $("btnFirewall");
  const err = $("err");
  btn.disabled = true;
  const was = btn.textContent;
  btn.textContent = "Разрешаю…";
  try {
    const r = await api().allow_firewall();
    if (r && r.ok) {
      err.hidden = true;
      btn.textContent = "Разрешено";
    } else if (r && r.needsAdmin) {
      err.hidden = false;
      err.textContent =
        "Нужны права администратора. Закройте программу, запустите "
        + "NetSpeakServer.exe правой кнопкой → «Запуск от имени "
        + "администратора» и повторите.";
    } else {
      err.hidden = false;
      err.textContent = "Не получилось: " + ((r && r.error) || "неизвестно");
    }
  } catch (e) {
    err.hidden = false;
    err.textContent = "Не получилось: " + e;
  } finally {
    setTimeout(() => {
      btn.textContent = was;
      btn.disabled = false;
    }, 2600);
  }
};

window.addEventListener("pywebviewready", onReady);
if (window.pywebview && window.pywebview.api) onReady();