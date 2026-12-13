import { story } from "./people.mjs";
import { clues } from "./materials.mjs";

export const VERSION = "1.4.1";
export const SAVE_KEY = "lastseen_episode01";
export const LEGACY_KEY = "lastseen_save";
export const SETTINGS_KEY = "lastseen_preferences";
export const defaults = { alerts: false, volume: 35, speed: "normal", hints: true, motion: true };
const own = (object, id) => typeof id === "string" && Object.hasOwn(object, id);

export function fresh() {
  return {
    version: 2, times: {}, segment: "S001", unlocked: {}, answers: {}, read: {}, clues: [],
    relations: {}, comparisons: [], pending: [], call: null, callAt: null, ending: null, notes: [], history: [],
    tutorial: "unlock", location: "intro", minute: 0,
  };
}

export function preferences(raw) {
  try {
    const data = JSON.parse(raw);
    return {
      alerts: data?.alerts === true,
      volume: Number.isFinite(data?.volume) ? Math.max(0, Math.min(100, data.volume)) : defaults.volume,
      speed: ["normal", "fast", "instant"].includes(data?.speed) ? data.speed : defaults.speed,
      hints: typeof data?.hints === "boolean" ? data.hints : defaults.hints,
      motion: typeof data?.motion === "boolean" ? data.motion : defaults.motion,
    };
  } catch { return { ...defaults }; }
}

export const clock = minute => `${Math.floor((1301 + minute) / 60)}:${String((1301 + minute) % 60).padStart(2, "0")}`;
const hasClues = (state, ...ids) => ids.every(id => state.clues.includes(id));
export const replied = (state, id) => Boolean(state.answers[id]?.ready);
export const archiveOpen = state => replied(state, "nia");
export const corroborated = state => state.call === "accepted" || state.relations.unknown >= 1 ||
  state.relations.mark >= 1 || hasClues(state, "update", "note");
export function responseLines(state, id) {
  const choice = state.answers[id].choice;
  if (id === "record" && state.answers[id].provisional) {
    return [
      "Оригинал получила. Второй источник сейчас недоступен. Дам осторожную цитату, сведения помечу как предварительные.",
      "Через полчаса выйдет короткое обновление. Полный материал пока держу в черновике.",
    ];
  }
  return story[id].choices[choice].lines;
}
const mark = (state, segment) => { if (segment > state.segment) state.segment = segment; };
function timestamp(state, at) {
  state.times[++state.minute] = at;
  return state.minute;
}
function advance(state, at, delay) {
  function reveal(id) {
    if (own(state.unlocked, id) || state.pending.some(item => item.kind === "incoming" && item.id === id)) return;
    if (!delay) {
      state.unlocked[id] = timestamp(state, at);
      return;
    }
    const last = Math.max(at, ...state.pending.filter(item => item.kind === "incoming").map(item => item.at));
    state.pending.push({ kind: "incoming", id, at: last + delay });
  }

  if (replied(state, "knock")) {
    mark(state, "S004");
    reveal("mark");
    reveal("alina");
  }
  if (replied(state, "mark") && replied(state, "alina")) {
    mark(state, "S006");
    if (state.clues.length) mark(state, "S007");
    if (hasClues(state, "news")) mark(state, "S008");
  }
  if (replied(state, "mark") && replied(state, "alina") && hasClues(state, "photo", "call", "news")) {
    mark(state, "S009");
    reveal("claim");
  }
  if (replied(state, "claim") && !state.call) {
    mark(state, "S010");
    state.call = "scheduled";
    state.pending.push({ kind: "call", at: at + delay });
  }
  if (["accepted", "declined"].includes(state.call)) {
    mark(state, "S011");
    reveal("pavel");
    reveal("alinaAgain");
  }
  if (replied(state, "pavel") && hasClues(state, "ledger")) {
    reveal("denis");
    reveal("markAgain");
  }
  if (replied(state, "denis") && replied(state, "markAgain") && replied(state, "alinaAgain") && hasClues(state, "flat")) reveal("veraAgain");
  if (replied(state, "veraAgain")) reveal("nia");
  if (archiveOpen(state)) mark(state, "S012");
  if (archiveOpen(state) && state.comparisons.length === 3 && hasClues(state, "export", "account", "witness")) {
    mark(state, "S013");
    reveal("record");
  }
  if (replied(state, "record")) {
    const final = state.answers.record.choice;
    state.ending = final === "withdraw" ? "blocked" : final === "blame" || state.answers.record.provisional ? "wrong" : "truth";
    mark(state, "S015");
  }
}

export function availableClue(state, id) {
  if (!own(clues, id) || state.ending || !Object.hasOwn(state.unlocked, "knock")) return false;
  const gates = { ledger: replied(state, "pavel"), witness: replied(state, "denis"),
    account: replied(state, "markAgain"), export: archiveOpen(state) };
  return gates[id] ?? true;
}

export function send(state, id, choice, at, delay) {
  if (state.ending || !own(state.unlocked, id) || !own(story[id].choices, choice) || state.answers[id]) return false;
  const response = story[id].choices[choice];
  state.answers[id] = {
    choice, ready: false, shown: 0, sent: timestamp(state, at), received: null,
    provisional: id === "record" && choice === "source" && !corroborated(state),
  };
  state.relations[story[id].who] = (state.relations[story[id].who] ?? 0) + response.trust;
  state.pending.push({ kind: "reply", id, at: at + delay });
  if (id === "knock") mark(state, "S003");
  if (id === "alina") mark(state, "S005");
  if (id === "record") mark(state, "S014");
  return true;
}

export function collect(state, id, at = Date.now(), delay = 1100) {
  if (!availableClue(state, id) || state.clues.includes(id)) return false;
  state.clues.push(id);
  advance(state, at, delay);
  return true;
}

export function unlock(state) {
  if (state.location !== "lock") return false;
  state.location = "phone";
  if (!Object.hasOwn(state.unlocked, "knock")) {
    state.unlocked.knock = 0;
    const now = Date.now();
    state.times = { 0: now };
    mark(state, "S002");
  }
  if (state.tutorial === "unlock") state.tutorial = "messages";
  return true;
}

export function resolveCall(state, accept, at, delay) {
  if (state.call !== "ringing" || state.ending) return false;
  state.call = accept ? "active" : "declined";
  if (!accept) advance(state, at, delay);
  return true;
}

export function hangUp(state, at, delay) {
  if (state.call !== "active") return false;
  state.call = "accepted";
  advance(state, at, delay);
  return true;
}

export function tick(state, at, delay) {
  let changed = false;
  while (state.pending.length) {
    state.pending.sort((a, b) => a.at - b.at);
    if (state.pending[0].at > at) break;
    const event = state.pending.shift();
    if (event.kind === "incoming") state.unlocked[event.id] = timestamp(state, event.at);
    changed = true;
    if (event.kind === "call" && state.call === "scheduled") {
      state.call = "ringing";
      state.callAt = timestamp(state, event.at);
    }
    if (event.kind === "reply" && state.answers[event.id] && !state.answers[event.id].ready) {
      const answer = state.answers[event.id];
      const lines = responseLines(state, event.id);
      answer.received = timestamp(state, event.at);
      answer.shown++;
      answer.ready = answer.shown === lines.length;
      if (!answer.ready) state.pending.push({ ...event, at: event.at + Math.min(7000, Math.round(delay * .65)) });
    }
    advance(state, event.at, delay);
  }
  return changed;
}

export function readSave(raw) {
  try {
    const state = JSON.parse(raw);
    if (state?.version !== 2 || !["intro", "lock", "phone"].includes(state.location) ||
      !["unlock","messages","thread","choose","send","wait","home","photo","save","journal","done"].includes(state.tutorial) ||
      !/^S0(0[1-9]|1[0-6])$/.test(state.segment) || ![null,"scheduled","ringing","active","declined","accepted"].includes(state.call) ||
      ![null,"blocked","wrong","truth"].includes(state.ending) || !Number.isInteger(state.minute) ||
      state.minute < 0 || state.minute > 140 || !state.answers || !state.unlocked || !state.read || !state.relations ||
      !Array.isArray(state.comparisons) || !state.comparisons.every(id => ["timestamps", "witness", "order"].includes(id)) ||
      new Set(state.comparisons).size !== state.comparisons.length || !Array.isArray(state.clues) || !Array.isArray(state.notes) || !Array.isArray(state.pending) || !Array.isArray(state.history)) return null;
    if (!state.clues.every(id => own(clues, id)) || new Set(state.clues).size !== state.clues.length) return null;
    if (!Object.entries(state.unlocked).every(([id, time]) => own(story, id) && Number.isInteger(time) && time >= -149 && time <= state.minute)) return null;
    if (!Object.entries(state.answers).every(([id, answer]) => own(state.unlocked, id) && own(story[id].choices, answer?.choice) &&
      typeof answer.ready === "boolean" && typeof answer.provisional === "boolean" && Number.isInteger(answer.sent) && Number.isInteger(answer.shown) &&
      answer.shown >= 0 && answer.shown <= responseLines(state, id).length &&
      (answer.shown ? Number.isInteger(answer.received) : answer.received === null) &&
      answer.ready === (answer.shown === responseLines(state, id).length))) return null;
    if ((state.callAt !== null && (!Number.isInteger(state.callAt) || state.callAt < 0 || state.callAt > state.minute)) ||
      !state.history.every(id => ["search", "update", "tram", "transit"].includes(id)) ||
      !Object.values(state.read).every(Number.isInteger) ||
      !Object.values(state.relations).every(Number.isInteger)) return null;
    if (!state.notes.every(note => typeof note?.id === "string" &&
      /^(?:[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}|note-\d+-\d+)$/.test(note.id) && typeof note.title === "string" &&
      typeof note.text === "string" && Number.isFinite(note.created) && Number.isFinite(note.updated))) return null;
    if (!state.pending.every(event => Number.isFinite(event?.at) && (event.kind === "call" ||
      (event.kind === "incoming" && own(story, event.id) && !own(state.unlocked, event.id)) ||
      (event.kind === "reply" && own(state.answers, event.id)))) ||
      !Object.entries(state.answers).every(([id, a]) => a.ready || state.pending.some(e => e.kind === "reply" && e.id === id)) ||
      (state.call === "scheduled" && !state.pending.some(e => e.kind === "call")) ||
      (state.ending && !replied(state, "record"))) return null;
    if (!state.times || typeof state.times !== "object" || Array.isArray(state.times)) state.times = {};
    if (!validChapter(state.ending, state.chapter)) delete state.chapter;
    return state;
  } catch { return null; }
}

export function nextLead(state) {
  const available = id => own(state.unlocked, id) && !state.answers[id];
  if (available("knock")) return "Сообщения → Неизвестный номер. Узнай, почему тебе пишут о ночи 13 ноября.";
  if (available("mark")) return "Сообщения → Марк. Спроси, где он был и брал ли твой телефон.";
  if (available("alina")) return "Сообщения → Алина. Выясни, что она видела у лестницы.";
  if (replied(state, "knock") && !hasClues(state, "photo")) return "Фото → Служебная лестница → сведения ⓘ. Сохрани в журнал время снимка IMG_1148.";
  if (hasClues(state, "photo") && !hasClues(state, "call")) return "Телефон → Недавние. Найди пропущенный звонок в 00:17 и сохрани список в журнал.";
  if (hasClues(state, "call") && !hasClues(state, "news")) return "Браузер → Архив новостей. Сохрани статью от 14 ноября о поиске очевидцев.";
  if (available("claim")) return "Сообщения → Неизвестный номер. Уточни, какой снимок пришёл с твоего телефона.";
  if (state.call === "scheduled") return "Ожидай звонка Павла. Он дежурил у лестницы в ночь падения.";
  if (available("pavel")) return "Сообщения → Павел. Попроси выписку, чтобы проверить время вызова скорой.";
  if (replied(state, "pavel") && !hasClues(state, "ledger")) return "Сообщения → Павел. Сохрани выписку смены под его ответом.";
  if (available("alinaAgain")) return "Сообщения → Алина. Попроси уточнить, у кого она видела телефон.";
  if (available("denis")) return "Сообщения → Денис. Спроси, что он помнит о падении.";
  if (available("markAgain")) return "Сообщения → Марк. Сверь его слова с выпиской смены.";
  if (replied(state, "denis") && !hasClues(state, "witness")) return "Сообщения → Денис. Сохрани его показания в журнал.";
  if (replied(state, "markAgain") && !hasClues(state, "account")) return "Сообщения → Марк. Сохрани его показания о телефоне.";
  if (replied(state, "claim") && !hasClues(state, "flat")) return "Фото → Кухня Алины → сведения ⓘ. Сохрани дату оригинала и сравни её с датой отправки.";
  if (available("veraAgain")) return "Сообщения → Вера. Обсуди, что можно раскрыть редакции.";
  if (available("nia")) return "Сообщения → Нина. Запроси материалы редакции.";
  if (archiveOpen(state) && !hasClues(state, "export")) return "Сообщения → Нина → Папка редакции. Сохрани данные о пересылке.";
  if (archiveOpen(state) && state.comparisons.length < 3) return "Папка редакции → Сверить версии. Проверь даты, показания и порядок событий. Готово " + state.comparisons.length + " из 3.";
  if (available("record")) return "Сообщения → Нина. Реши, что редакция может опубликовать.";
  if (state.pending.some(item => item.id === "record" && item.kind === "incoming")) return "Сверка закончена. Нина скоро напишет, чтобы согласовать публикацию.";
  if (state.pending.some(item => item.id === "claim" && item.kind === "incoming")) return "Снимок, звонок и статья в журнале. Дождись сообщения с неизвестного номера.";
  return "Дождись сообщения. Пока можно сверить время событий в журнале на вкладке «Хронология».";
}

export function compare(state, id, choice, at = Date.now(), delay = 1100) {
  if (state.ending || !archiveOpen(state) || !hasClues(state, "export") ||
      !["timestamps", "witness", "order"].includes(id) || state.comparisons.includes(id)) return false;
  if (id === "witness" && !hasClues(state, "witness", "ledger")) return false;
  if (id === "order" ? choice !== "photo:ledger:export:help" : choice !== "supported") return false;
  state.comparisons.push(id);
  advance(state, at, delay);
  return true;
}

export function validChapter(ending, chapter) {
  if (!chapter || !["truth", "wrong", "blocked"].includes(ending)) return false;
  if (!["ticket", "care"].includes(chapter.answer)) return false;
  if (["files", "decision"].includes(chapter.step)) return true;
  return chapter.step === "done" && ["private", "quiet", "public"].includes(chapter.route)
    && !(ending === "blocked" && chapter.route === "public");
}

export function advanceChapter(state, choice) {
  if (!state.ending) return false;
  const chapter = state.chapter;
  if (!chapter && ["ticket", "care"].includes(choice)) {
    state.chapter = { step: "files", answer: choice };
  } else if (chapter?.step === "files" && choice === "reported") {
    chapter.step = "decision";
  } else if (chapter?.step === "decision" && validChapter(state.ending, { ...chapter, step: "done", route: choice })) {
    state.chapter = { ...chapter, step: "done", route: choice };
  } else if (chapter?.step === "done" && choice === "again") {
    state.chapter = { step: "decision", answer: chapter.answer };
  } else return false;
  return true;
}

export function localTime(timestamp = Date.now()) {
  const date = new Date(timestamp);
  return [date.getHours(), date.getMinutes()].map(n => String(n).padStart(2, "0")).join(":");
}

export function messageTime(state, minute) {
  const time = state.times?.[minute];
  return Number.isFinite(time) ? localTime(time) : clock(minute);
}
