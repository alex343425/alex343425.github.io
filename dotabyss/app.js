"use strict";

const catalog = window.equipmentCatalog;
const $ = (id) => document.getElementById(id);
const strings = {
  game: ["ドットアビス", "DotAbyss"],
  title: ["装備図鑑", "裝備圖鑑"],
  scope: ["RANK 4以上の武器・防具・アクセサリ。金枠と赤枠の装備を収録。",
          "收錄 RANK 4 以上的金框、紅框武器、防具與飾品。"],
  search: ["装備名・効果で検索", "搜尋裝備名或能力"],
  placeholder: ["例：弓兵、会心率、紋章", "例如：弓兵、暴擊率、紋章"],
  filters: ["絞り込み", "篩選條件"],
  critAttackOnly: ["会心時の攻撃UPのみ", "只顯示會心加攻"],
  reset: ["リセット", "重設"],
  language: ["表示言語", "顯示語言"],
  table: ["装備一覧", "裝備列表"],
  scroll: ["横にスクロールして全列を表示", "橫向捲動可查看完整欄位"],
  loading: ["読み込み中", "載入中"],
  error: ["装備データを読み込めませんでした。", "無法載入裝備資料。"],
  image: ["画像", "圖片"],
  imageUnavailable: ["画像なし", "缺少圖片"],
  name: ["装備名", "裝備名"],
  category: ["分類", "分類"],
  rarity: ["レアリティ", "稀有度"],
  crest: ["紋章", "紋章種類"],
  parameter: ["能力値範囲", "能力值範圍"],
  effect1: ["効果1", "效果1"],
  effect2: ["効果2", "效果2"],
  effect3: ["効果3", "效果3"],
  all: ["すべて", "全部"],
  allOf: ["すべての", "所有"],
  empty: ["一致する装備がありません。", "找不到符合條件的裝備。"],
  pieces: ["件", "筆"],
  appraisalYes: ["鑑定可", "可鑑定"],
  appraisalNo: ["鑑定不可", "不可鑑定"],
  noThird: ["第3効果なし", "無第三格"],
  pool: ["ランダム効果プール", "隨機能力池"],
  chance: ["抽選確率", "抽中機率"],
  poolNote: ["確率は参考値です。効果1・2と同じ効果が候補に含まれる場合、確率が変わることがあります。", "僅供參考，若能力池有與前兩個效果相符效果時可能有變動"],
  close: ["閉じる", "關閉"],
  snapshot: ["データ更新", "資料快照"],
  statNote: ["能力値は基礎値と抽選加算値の合計。効果欄には抽選可能な最小値と最大値を表示。",
             "能力值為基礎值加上隨機加值。效果欄顯示各隨機數值的最小值與最大值。"],
  dataNote: ["同じ装備は1行にまとめ、鑑定できるものを優先します。紋章はマスターデータの装備区分に従います。",
             "相同裝備合併為一列，優先顯示可鑑定的版本。紋章依遊戲主資料中的裝備標記顯示。"],
  translationNote: ["繁體中文は AbyssMod の訳文を優先し、未収録の項目を補訳しています。",
                    "繁體中文優先採用本機 AbyssMod 譯文，並補譯 MOD 尚未收錄的項目。"],
};
const kinds = {weapon: ["武器", "武器"], armor: ["防具", "防具"], accessory: ["アクセサリ", "飾品"]};
const subtypes = {
  weapon: {
    1010: ["片手剣", "單手劍"], 1020: ["大剣", "大劍"], 1030: ["拳", "拳套"], 1040: ["弓", "弓"],
    1050: ["銃", "槍械"], 1060: ["杖", "杖"], 1070: ["魔導書", "魔導書"], 1080: ["ツルハシ", "十字鎬"],
  },
  armor: {2010: ["鎧", "鎧甲"], 2020: ["マント", "披風"], 2030: ["服", "服裝"]},
  accessory: {
    ring: ["指輪", "戒指"], monument: ["モニュメント", "紀念碑"], talisman: ["タリスマン", "護符"],
    hair: ["髪飾り", "髮飾"], charm: ["チャーム", "吊飾"],
  },
};
const rarities = {3: ["3 · 金枠", "3 · 金框"], 4: ["4 · 赤枠", "4 · 紅框"]};
const crests = {0: ["—", "—"], 2: ["情熱", "情熱"], 3: ["衝撃", "衝擊"]};
const parameters = {
  1: ["HP", "HP"], 2: ["攻撃力", "攻擊力"], 3: ["防御力", "防禦力"], 8: ["炎上耐性", "燃燒抗性"],
  9: ["凍結耐性", "冰凍抗性"], 10: ["石化耐性", "石化抗性"], 11: ["麻痺耐性", "麻痺抗性"],
  12: ["魅了耐性", "魅了抗性"], 13: ["喪失耐性", "喪失抗性"],
};

let language = 0;
const t = (key) => strings[key][language];
const categoryName = (kind, subtype) => [kinds[kind][language], subtypes[kind][subtype][language]].join(" – ");
const normalized = (text) => text.normalize("NFKC").toLocaleLowerCase();
const range = (min, max) => min === max ? String(min) : `${min}–${max}`;
const kindOrder = Object.keys(kinds);
const ranks = catalog ? [...new Set(catalog.items.map((item) => item.rank))].sort((a, b) => a - b) : [];
const critAttackEffect = 161; // Masterdata enchantment_no for 攻撃UP on critical hit.

function node(tag, className, content) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (content !== undefined) element.textContent = content;
  return element;
}

function option(parent, label, value) {
  parent.append(new Option(label, value));
}

function translateControls() {
  document.documentElement.lang = language ? "zh-Hant" : "ja";
  document.title = `${t("title")} | ${t("game")}`;
  for (const element of document.querySelectorAll("[data-i18n]")) {
    element.textContent = t(element.dataset.i18n);
  }
  for (const element of document.querySelectorAll("[data-label]")) {
    element.setAttribute("aria-label", t(element.dataset.label));
  }
  for (const button of document.querySelectorAll("[data-lang]")) {
    button.setAttribute("aria-pressed", String(button.dataset.lang === document.documentElement.lang));
  }
  $("search").placeholder = t("placeholder");
  const previous = ["rank", "rarity", "category"].map((id) => $(id).value);
  for (const id of ["rank", "rarity", "category"]) {
    $(id).replaceChildren();
    option($(id), t("all"), "");
  }
  for (const rank of ranks) option($("rank"), `RANK ${rank}`, rank);
  for (const rarity of [3, 4]) option($("rarity"), rarities[rarity][language], rarity);
  for (const kind of kindOrder) {
    const group = document.createElement("optgroup");
    group.label = kinds[kind][language];
    option(group, t("allOf") + group.label, kind);
    for (const subtype of Object.keys(subtypes[kind])) {
      option(group, categoryName(kind, subtype), `${kind}:${subtype}`);
    }
    $("category").append(group);
  }
  ["rank", "rarity", "category"].forEach((id, index) => { $(id).value = previous[index]; });
  if (catalog) {
    $("snapshot").textContent = `${t("snapshot")} ${catalog.date} · `;
    $("source").href = `https://github.com/DotAbyss/Masterdata/commit/${catalog.revision}`;
  }
}

function description(effect, lang) {
  return effect.text[lang].replace(/\{(\d+)\}/g, (_, index) => {
    const values = effect.values[index];
    return range(values[0], values.at(-1));
  });
}

function effectContent(id) {
  const effect = catalog.effects[id];
  const wrapper = node("div", "effect");
  wrapper.append(node("strong", "effect-name", effect.name[language]));
  const text = node("div", "description");
  for (const segment of effect.text[language].split(/(\{\d+\}%?)/g)) {
    const field = /^\{(\d+)\}(%)?$/.exec(segment);
    if (!field) {
      text.append(segment);
      continue;
    }
    const values = effect.values[field[1]];
    text.append(node("span", "effect-value", range(values[0], values.at(-1)) + (field[2] ?? "")));
  }
  wrapper.append(text);
  return wrapper;
}

function getSearchData(item, ids) {
  const [stat, base, min, max] = item.parameter;
  const values = range(base + min, base + max);
  return normalized([
    ...ids, ...item.name, ...kinds[item.kind], ...subtypes[item.kind][item.category],
    ...crests[item.crest], ...parameters[stat], values,
    ...item.slots.flat().flatMap((id) => {
      const effect = catalog.effects[id];
      return [...effect.name, description(effect, 0), description(effect, 1)];
    }),
  ].join(" "));
}

function showPool(item) {
  $("pool-title").textContent = `${t("pool")} ${item.pool}`;
  $("pool-item").textContent = `${item.name[language]} · ${t("effect3")} · ${t(item.appraisal ? "appraisalYes" : "appraisalNo")}`;
  const pool = catalog.pools[item.pool];
  const total = pool.reduce((sum, effect) => sum + effect.weight, 0);
  $("pool-effects").replaceChildren(...pool.map(({id, weight}) => {
    const entry = node("li");
    const chance = node("div", "pool-chance");
    chance.append(node("small", "minor", t("chance")), `${(100 * weight / total).toFixed(2)}%`);
    entry.append(effectContent(id), chance);
    return entry;
  }));
  $("pool-dialog").showModal();
}

function equipmentIcon(item) {
  const icon = node("span", "icon");
  if (!item.image) {
    icon.textContent = "—";
    icon.setAttribute("role", "img");
    icon.setAttribute("aria-label", t("imageUnavailable"));
    icon.title = t("imageUnavailable");
    return icon;
  }
  // Thumbnail_Equipment_174 caps the decoration at RANK 5, independently of the digit.
  const color = item.rarity === 4 ? "red" : "gold";
  const variant = item.rank === 4 ? 2 : 3;
  const type = item.kind === "accessory" ? "3010" : item.category;
  const layer = (name) => `url("./assets/frames/${name}.png")`;
  icon.style.backgroundImage = layer(`${color}-${variant}`);
  const art = node("img", "icon-art");
  art.src = `./assets/equipment/${item.image}.png`;
  art.alt = "";
  art.loading = "lazy";
  const rank = node("span", "icon-rank");
  rank.style.backgroundImage = `${layer(`digit-${item.rank}`)}, ${layer(`${color}-rank-${variant}`)}`;
  const badge = node("span", `icon-type ${item.kind}`);
  badge.style.setProperty("--type-image", layer(`type-${type}`));
  icon.append(art, rank, badge);
  if (item.crest) {
    const crest = node("span", "icon-crest");
    crest.style.backgroundImage = layer(`crest-${item.crest}`);
    icon.append(crest);
  }
  return icon;
}

function tableRow(item) {
  const row = node("tr");
  const picture = node("td");
  picture.append(equipmentIcon(item));
  const name = node("th", null, item.name[language]);
  name.scope = "row";
  name.append(node("small", "item-id", item.id));
  const rarity = node("td", "center");
  rarity.append(node("span", `tag rarity-${item.rarity}`, rarities[item.rarity][language]));
  const crest = node("td", "center");
  crest.append(node("span", item.crest ? `tag ${item.crest === 2 ? "passion" : "impact"}` : "minor",
    crests[item.crest][language]));
  const [stat, base, min, max, step] = item.parameter;
  const unit = stat >= 8 ? "%" : "";
  const stats = node("td");
  stats.append(
    node("span", "stat-name", parameters[stat][language]),
    node("strong", "number", range(base + min, base + max) + unit),
    node("small", "minor", `${base} + (${range(min, max)})${step > 1 ? ` · Δ${step}` : ""}`),
  );
  row.append(picture, name, node("td", "description", categoryName(item.kind, item.category)),
    node("td", "center number", item.rank), rarity, crest, stats);
  item.slots.forEach((effects, index) => {
    const cell = node("td");
    if (index === 2 && item.pool) {
      const button = node("button", "pool-button", `${t("pool")} ${item.pool}`);
      button.type = "button";
      button.setAttribute("aria-haspopup", "dialog");
      button.addEventListener("click", () => showPool(item));
      cell.append(button);
    } else if (effects.length) {
      cell.append(...effects.map(effectContent));
    } else if (index < 2) {
      cell.append(node("span", "minor", "—"));
    }
    if (index === 2) {
      const label = item.appraisal === null ? "noThird" : item.appraisal ? "appraisalYes" : "appraisalNo";
      cell.append(node("small", item.appraisal ? "minor appraisal-yes" : "minor", t(label)));
    }
    row.append(cell);
  });
  return row;
}

function groupEquipment(items) {
  const groups = new Map();
  for (const item of items) {
    const {id, appraisal, ...fields} = item;
    const key = JSON.stringify([fields, appraisal === null]);
    const group = groups.get(key);
    if (!group) {
      groups.set(key, {item, ids: [id]});
      continue;
    }
    group.ids.push(id);
    if (appraisal === group.item.appraisal ? id < group.item.id : appraisal === true) {
      group.item = item;
    }
  }
  return [...groups.values()];
}

const groups = catalog ? groupEquipment(catalog.items).sort(({item: a}, {item: b}) =>
  kindOrder.indexOf(a.kind) - kindOrder.indexOf(b.kind) ||
  b.rarity - a.rarity || b.rank - a.rank ||
  a.category.localeCompare(b.category) || a.id - b.id
) : [];
const searchIndex = new Map(groups.map(({item, ids}) => [item.id, getSearchData(item, ids)]));

function render() {
  if (!catalog) {
    $("results").textContent = t("error");
    return;
  }
  const rank = $("rank").value;
  const rarity = $("rarity").value;
  const [kind, subtype] = $("category").value.split(":");
  const critAttackOnly = $("crit-attack-only").checked;
  const terms = normalized($("search").value.trim()).split(/[\s、,]+/).filter(Boolean);
  const matches = groups.filter(({item}) =>
    (!rank || rank === String(item.rank)) &&
    (!rarity || rarity === String(item.rarity)) &&
    (!kind || kind === item.kind) &&
    (!subtype || subtype === item.category) &&
    (!critAttackOnly || item.slots[2].includes(critAttackEffect)) &&
    terms.every((term) => searchIndex.get(item.id).includes(term))
  );
  if (matches.length) {
    $("equipment").replaceChildren(...matches.map(({item}) => tableRow(item)));
  } else {
    const empty = node("td", "empty", t("empty"));
    empty.colSpan = 10;
    const row = node("tr");
    row.append(empty);
    $("equipment").replaceChildren(row);
  }
  $("results").textContent = `${matches.length} / ${groups.length} ${t("pieces")}`;
  $("table-window").scrollTop = 0;
}

const form = $("filters");
form.addEventListener("submit", (event) => event.preventDefault());
form.addEventListener("input", render);
form.addEventListener("reset", () => {
  // Rebuilt option lists may have inherited a selected filter after changing languages.
  requestAnimationFrame(() => {
    $("search").value = "";
    for (const id of ["rank", "rarity", "category"]) $(id).value = "";
    render();
    $("table-window").scrollLeft = 0;
  });
});
for (const button of document.querySelectorAll("[data-lang]")) {
  button.addEventListener("click", () => {
    const next = Number(button.dataset.lang !== "ja");
    if (language !== next) {
      language = next;
      translateControls();
      render();
    }
  });
}

// Same three equipment variants as the in-game example.
for (const id of [18140440, 15040541, 15030531]) {
  const item = catalog?.items.find((entry) => entry.id === id);
  if (item) $("showcase").append(equipmentIcon(item));
}
translateControls();
render();
