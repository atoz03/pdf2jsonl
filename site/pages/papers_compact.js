"use strict";

const {DATA: data, esc, icon, LOGO, kindLabel: kindName} = K;
const {papers, traits, stats} = data;
const byId = id => document.getElementById(id);
const setText = (id, value) => { byId(id).textContent = value; };
const number = value => Number(value).toLocaleString("zh-CN");
const normalized = value => String(value ?? "").normalize("NFKC").toLowerCase().trim();
const valueText = value => Array.isArray(value) ? value.join("、") :
  value && typeof value === "object" ? JSON.stringify(value) : String(value ?? "—");
const links = {records: "提取记录 JSONL", validation: "校验报告", errors: "被拒候选 JSONL", manifest: "运行清单"};
const reviewLabels = {
  auto_validated: "自动校验", pending_review: "待复核", model_verified: "模型复核",
  expert_approved: "专家确认", rejected: "已拒绝"
};
const partNames = {supplement: "补充材料", appendix: "附录"};
const label = field => data.field_labels[field] || field;
const numbers = array => array.map((_, index) => index);

const paperIndexes = numbers(papers);
const traitIndexes = numbers(traits);
const paperTraits = papers.map(() => []);
traits.forEach((trait, index) => {
  trait.members.forEach(([paper, rows]) => paperTraits[paper].push([index, rows]));
});
const paperSearch = papers.map(paper => normalized([
  paper.title, paper.id, paper.doi, paper.journal, paper.year,
  ...paper.records.flatMap(record => ["trait_names", ...data.locus_fields]
    .flatMap(field => record.values[field] || []))
].join(" ")));
const searchWords = value => normalized(value).split(/\s+/).filter(Boolean);
const matches = (string, words) => words.every(word => string.includes(word));
const doiUrl = doi => "https://doi.org/" + doi.split("/").map(encodeURIComponent).join("/");
const externalLink = (url, text, cls = "source-link") => url ?
  `<a class="${cls}" href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(text)}</a>` : "—";
function pdfLink(paper, record) {
  if (!record.page) return "—";
  const main = !record.part || record.part === "main_text";
  const label = main ? "PDF" : partNames[record.part] || record.part;
  const matchingParts = paper.supplements.filter(part => part.part === record.part || part.part?.startsWith(record.part + ":"));
  // Without a unique matching part, show the locator without linking to an unrelated PDF.
  const url = main ? paper.files.pdf : matchingParts.length === 1 ? matchingParts[0].pdf_url : null;
  const text = `${label} 第 ${record.page} 页`;
  return url ? externalLink(`${url}#page=${encodeURIComponent(record.page)}`, text) : esc(text);
}
const emptyRow = (columns, message) => `<tr><td class="empty-cell" colspan="${columns}">${esc(message)}</td></tr>`;
const checkCard = (caption, value, problem = false) =>
  `<div class="card check${problem ? " problem" : ""}">${esc(caption)} <b>${esc(value)}</b></div>`;

let currentPaper = 0;
let filteredPapers = paperIndexes;
let paperPage = 0;
let currentTab = "records";
let activeTrait = 0;
let filteredTraits = traitIndexes;
let traitPage = 0;
let memberPage = 0;
const paperPageSize = 16;
const traitPageSize = 15;
const memberPageSize = 10;

function pageCount(total, size) {
  return Math.ceil(total / size);
}
function updatePager(prefix, page, total, size) {
  const pages = pageCount(total, size);
  setText(`${prefix}-page`, pages ? `${page + 1} / ${pages}` : "0 / 0");
  byId(`${prefix}-prev`).disabled = page < 1;
  byId(`${prefix}-next`).disabled = page + 1 >= pages;
}
function pageItems(items, page, size) {
  return items.slice(page * size, (page + 1) * size);
}
function staticSummary() {
  const version = data.versions.join(" / ");
  const profiles = data.profiles.join(" / ");
  const yearsLabel = stats.year_first === stats.year_last ? stats.year_first : `${stats.year_first}–${stats.year_last}`;
  setText("version-pill", `v${version}`);
  byId("version-pill").hidden = !version;
  setText("agg-btn-count", number(stats.papers));
  setText("footer", ["BreedTrace", version && `契约 ${version}`, profiles].filter(Boolean).join(" · "));
  const pills = [profiles, stats.papers && `${number(stats.integrity)} / ${number(stats.papers)} 篇产物校验一致`];
  byId("hero-pills").innerHTML = pills.filter(Boolean).map(pill => `<span class="tag brand">${esc(pill)}</span>`).join("");
  const cards = [
    [number(stats.papers), "论文", yearsLabel ? `${yearsLabel} 年` : "", "library"],
    [number(stats.records), "提取记录", `含 ${number(stats.system)} 条文件清单`, "table"],
    [number(stats.shared), "跨文性状", `共 ${number(traits.length)} 个性状名称`, "link"],
    [number(stats.evidence), "原文证据", "含 PDF 页码及引句", "file"],
    [`${number(stats.valid)}/${number(stats.papers)}`, "运行校验通过", `${number(stats.pending)} 条待复核 · ${number(stats.rejected)} 条候选被拒`, "check"]
  ];
  byId("stats").innerHTML = cards.map(([count, name, description, symbol], index) =>
    `<div class="card stat${index === 4 && stats.valid && stats.valid === stats.papers ? " good" : ""}"><div class="label">${name}${icon(symbol)}</div><div class="num">${count}</div><div class="small">${description}</div></div>`).join("");
  const aggregate = [[stats.trait_papers, "有性状记录的论文"], [traits.length, "性状名称"],
    [stats.shared, "跨文性状"], [stats.edges, "论文—性状连线"]];
  byId("aggregate-summary").innerHTML = aggregate.map(([count, name]) =>
    `<div class="card item"><div class="n">${number(count)}</div><div class="l">${name}</div></div>`).join("");
  const years = [...new Set(papers.map(paper => paper.year).filter(year => year != null))].sort((a, b) => b - a);
  byId("year-filter").insertAdjacentHTML("beforeend", years.map(year =>
    `<option value="${esc(year)}">${esc(year)} 年</option>`).join(""));
  byId("scan-notes").hidden = !data.diagnostics.length;
  byId("scan-items").innerHTML = data.diagnostics.map(note => `<li>${esc(note.path)} · ${esc(note.message)}</li>`).join("");
  if (!stats.shared) byId("trait-filter").value = "all";
}

function renderPaperList(resetScroll = false) {
  setText("paper-count", `${number(filteredPapers.length)} / ${number(papers.length)}`);
  const items = pageItems(filteredPapers, paperPage, paperPageSize);
  const list = byId("paper-list");
  const offset = resetScroll ? 0 : list.scrollTop;
  list.innerHTML = items.map(index => {
    const paper = papers[index];
    const active = index === currentPaper;
    return `<button type="button" class="paper-item${active ? " active" : ""}" data-paper="${index}" ${active ? 'aria-current="true"' : ""}>
      <span class="t">${esc(paper.title)}</span><span class="m">${esc([paper.year, paper.run.id ? `${paper.records.length} 条记录` : "未抽取"].filter(Boolean).join(" · "))}</span>
    </button>`;
  }).join("") || '<p class="empty-inline">没有符合条件的论文。</p>';
  list.scrollTop = offset;
  updatePager("paper", paperPage, filteredPapers.length, paperPageSize);
}
function applyPaperFilter() {
  const query = searchWords(byId("paper-search").value);
  const year = byId("year-filter").value;
  filteredPapers = paperIndexes.filter(index =>
    (!year || String(papers[index].year) === year) && matches(paperSearch[index], query));
  paperPage = 0;
  byId("paper-list").scrollTop = 0;
  if (!filteredPapers.includes(currentPaper)) {
    choosePaper(filteredPapers[0] ?? -1);
  } else {
    renderPaperList();
  }
}
function choosePaper(index) {
  currentPaper = index;
  const paper = papers[currentPaper];
  byId("paper-explorer").hidden = !paper;
  byId("evidence-filter").value = "";
  byId("loci-filter").value = "";
  renderPaperList();
  if (!paper) {
    byId("paper-head").innerHTML = "<h2>没有匹配论文</h2><div class='meta'>可修改关键词或年份后重试。</div>";
    return;
  }
  const tags = [`${paper.records.length} 条记录`, `${paper.evidence} 条原文证据`, paper.page_count && `${paper.page_count} 页`];
  byId("paper-head").innerHTML = `<h2>${esc(paper.title)}</h2>
    <div class="meta">${paper.year ? `<span>${esc(paper.year)} 年</span>` : ""}${paper.journal ? `<span>${esc(paper.journal)}</span>` : ""}
      ${paper.doi ? externalLink(doiUrl(paper.doi), paper.doi) : ""}</div>
    <div class="badges">${tags.filter(Boolean).map(tag => `<span class="tag brand">${esc(tag)}</span>`).join("")}</div>
    <div class="actions">${[paper.files.pdf && externalLink(paper.files.pdf, "打开 PDF", "btn sm"),
      paper.files.records && externalLink(paper.files.records, "原始记录 JSONL", "btn sm")].filter(Boolean).join("")}</div>`;
  setText("tab-a", number(paper.records.length));
  setText("tab-s", number(paper.locus));
  setText("tab-e", number(paper.evidence));
  setText("tab-t", number(paperTraits[currentPaper].length + paper.relations.length));
  byId("record-filter").innerHTML = '<option value="">全部记录类型</option>' +
    Object.entries(paper.run.kinds).sort((a, b) => b[1] - a[1]).map(([kind, count]) =>
      `<option value="${esc(kind)}">${esc(kindName(kind))} · ${count}</option>`).join("");
  renderActive();
}

function recordCard(record, index, paper) {
  const values = Object.entries(record.values);
  const title = valueText(record.values.trait_names?.slice(0, 2) ?? record.values.method_name ?? kindName(record.kind));
  const displayPairs = pairs => pairs.map(([field, value]) => `<div><small>${esc(label(field))}</small><b>${esc(valueText(value))}</b></div>`).join("");
  const focusPairs = values.filter(([field]) => field !== "trait_names").slice(0, 4);
  const reviewClass = record.review === "auto_validated" ? "ok" : "amber";
  const evidence = record.quote ? `<div class="evidence-row">${pdfLink(paper, record)}
    <span class="locator">${esc(record.locator)}${record.table ? ` · ${esc(record.table)}` : ""}</span>
    <q>${esc(record.quote)}</q></div>` : "";
  const missing = Object.entries(record.missing);
  return `<article class="card assoc-card" id="record-${index}">
    <div class="assoc-top"><span class="tag brand">${esc(kindName(record.kind))}</span>
      <span class="tag ${reviewClass}">${esc(reviewLabels[record.review] || record.review)}</span></div>
    <h3>${esc(title)}</h3>
    ${record.finding ? `<p class="record-finding preview">${esc(record.finding)}</p>` : ""}
    ${record.kind === "asset_manifest" ? `<p class="small">${esc(record.locator || paper.id)}</p>` : ""}
    ${focusPairs.length ? `<div class="context">${displayPairs(focusPairs)}</div>` : ""}
    <details class="record-details"><summary>${record.quote ? "展开证据与字段" : "查看记录详情"}</summary>
      ${evidence}
      ${record.finding ? `<p class="record-finding">${esc(record.finding)}</p>` : ""}
      ${values.length ? `<div class="context">${displayPairs(values)}</div>` : ""}
      ${missing.length ? `<div class="missing">${missing.map(([field, why]) => `<span class="tag amber">${esc(field)} · ${esc(valueText(why))}</span>`).join("")}</div>` : ""}
      ${record.flags.length ? `<div class="small">校验提示 · ${esc(record.flags.join("、"))}</div>` : ""}
      <div class="mono">${esc(record.id)}</div>
    </details>
  </article>`;
}
function renderRecords(paper) {
  const kind = byId("record-filter").value;
  const visible = paper.records.map((record, index) => ({record, index})).filter(({record}) => !kind || record.kind === kind);
  visible.sort((a, b) => Number(a.record.kind === "asset_manifest") - Number(b.record.kind === "asset_manifest"));
  setText("record-count", `${number(visible.length)} / ${number(paper.records.length)} 条记录`);
  byId("record-grid").innerHTML = visible.map(({record, index}) => recordCard(record, index, paper)).join("") ||
    '<p class="card empty-inline">这篇论文还没有提取记录。</p>';
}
function recordButton(row, text) {
  return `<button class="link-button" type="button" data-jump-record="${row}">${esc(text)}</button>`;
}
function renderLoci(paper) {
  const words = searchWords(byId("loci-filter").value);
  const rows = paper.records.map((record, index) => ({
    record, index, values: data.locus_fields.filter(field => record.values[field])
      .map(field => `${label(field)} · ${valueText(record.values[field])}`)
  })).filter(({record, values}) => values.length && matches(normalized(
    [...values, record.values.chromosome, record.values.trait_names].join(" ")), words));
  setText("loci-count", `${number(rows.length)} / ${number(paper.locus)} 条记录`);
  byId("loci-body").innerHTML = rows.map(({record, index, values}) => `<tr>
    <td class="tight">${recordButton(index, kindName(record.kind))}</td><td>${values.map(esc).join("<br>")}</td>
    <td>${esc(valueText(record.values.chromosome))}</td><td>${esc(valueText(record.values.trait_names))}</td>
    <td class="tight">${pdfLink(paper, record)}</td></tr>`).join("") || emptyRow(5, "没有匹配的位点或标记记录。");
}
function renderEvidence(paper) {
  const words = searchWords(byId("evidence-filter").value);
  const rows = paper.records.map((record, index) => ({record, index})).filter(({record}) =>
    record.quote && record.page && matches(normalized([
      record.quote, record.locator, record.section, record.table, record.page, kindName(record.kind), record.id
    ].join(" ")), words));
  setText("evidence-count", `${number(rows.length)} / ${number(paper.evidence)} 条引文`);
  byId("evidence-body").innerHTML = rows.map(({record, index}) => `<tr>
    <td class="tight">${recordButton(index, kindName(record.kind))}</td>
    <td>${pdfLink(paper, record)}<div class="small">${esc([record.locator, record.table].filter(Boolean).join(" · "))}</div></td>
    <td><blockquote class="record-quote">${esc(record.quote)}</blockquote></td></tr>`).join("") || emptyRow(3, "没有匹配的原文引句。");
}
function renderEdges(paper) {
  const edges = paperTraits[currentPaper];
  setText("edge-count", `${edges.length} 条论文—性状边${paper.relations.length ? ` · ${paper.relations.length} 条结构化关系` : ""}`);
  byId("edge-body").innerHTML = edges.map(([trait, rows]) => `<tr><td class="mono">${paper.id}</td><td class="tight">记录性状</td>
    <td><button class="link-button" type="button" data-open-trait="${trait}">${esc(traits[trait].label)}</button></td>
    <td>${supportRecords(paper, rows, null)}</td></tr>`).join("") || emptyRow(4, "此论文的提取记录未标注性状名称。");
  byId("statement-table").hidden = !paper.relations.length;
  byId("statement-body").innerHTML = paper.relations.map(relation => `<tr><td>${esc(relation.subject)}</td><td>${esc(relation.predicate)}</td>
    <td>${esc(relation.object)}</td><td>${recordButton(relation.row, "查看记录")} · ${pdfLink(paper, paper.records[relation.row])}</td></tr>`).join("");
}
function renderSources(paper) {
  const description = ["论文正文", paper.page_count && `${paper.page_count} 页`,
    paper.size_bytes && `${(paper.size_bytes / 1048576).toFixed(2)} MiB`].filter(Boolean).join(" · ");
  const files = [
    [paper.files.pdf ? externalLink(paper.files.pdf, paper.id) : esc(paper.id), description,
      paper.sha256 ? `<code class="mono">${esc(paper.sha256)}</code><div class="small">SHA-256</div>` : "—"],
    ...(paper.doi ? [[externalLink(doiUrl(paper.doi), paper.doi), "DOI", "—"]] : []),
    ...Object.entries(links).filter(([type]) => paper.files[type])
      .map(([type, name]) => [externalLink(paper.files[type], name), name, esc(paper.run.id)]),
    ...paper.supplements.map(part => [externalLink(part.pdf_url, part.filename), "补充文件", esc(part.part)]),
    ...paper.source_parts.map(part => [esc(partNames[part.source_part] || part.source_part), "输入组成",
      esc(part.state_label_zh || part.state)])
  ];
  byId("source-body").innerHTML = files.map(([link, detail, status]) =>
    `<tr><td>${link}</td><td>${esc(detail)}</td><td>${status}</td></tr>`).join("");
}
function renderChecks(paper) {
  const run = paper.run;
  setText("run-caption", run.id ? [run.id, paper.version, paper.profile].filter(Boolean).join(" · ") : "尚无运行报告");
  const counts = [
    ["运行报告", run.valid == null ? "未校验" : run.valid ? "通过" : "未通过", run.valid === false],
    ["运行产物", run.integrity == null ? "未生成" : run.integrity ? "核对通过" : "需检查", run.integrity === false],
    ["候选记录", run.candidates ?? "—"], ["进入 JSONL", paper.records.length],
    ["待复核", run.review.pending_review || 0, Boolean(run.review.pending_review)],
    ["被拒候选", run.rejected.length, Boolean(run.rejected.length)]
  ];
  byId("checks").innerHTML = counts.map(args => checkCard(...args)).join("");
  byId("check-notes").innerHTML = run.notes.length ? `<div class="note"><ul class="notes-list">
    ${run.notes.map(note => `<li>${esc(note)}</li>`).join("")}</ul></div>` : "";
  byId("warning-card").hidden = !run.warnings.length;
  byId("warning-body").innerHTML = run.warnings.map(warning => `<tr><td class="mono">${esc(warning.code)}</td>
    <td>${warning.count}</td><td>${esc(warning.message)}</td></tr>`).join("");
  byId("rejected-card").hidden = !run.rejected.length;
  byId("rejected-body").innerHTML = run.rejected.map(rejected => `<tr><td>${esc(rejected.candidate_index)}</td>
    <td>${esc(rejected.stage)}</td><td class="mono">${esc(rejected.code)}</td><td>${esc(rejected.message)}</td></tr>`).join("");
}

const renderers = {records: renderRecords, loci: renderLoci, evidence: renderEvidence, edges: renderEdges,
  sources: renderSources, checks: renderChecks};
const tabs = [...document.querySelectorAll("[data-tab]")];
function renderActive() {
  if (papers[currentPaper]) renderers[currentTab](papers[currentPaper]);
}
function activateTab(tab) {
  currentTab = tab;
  tabs.forEach(button => {
    const active = button.dataset.tab === tab;
    button.classList.toggle("active", active);
    button.setAttribute("aria-selected", String(active));
    button.tabIndex = active ? 0 : -1;
    const panel = byId(button.getAttribute("aria-controls"));
    panel.classList.toggle("active", active);
    panel.hidden = !active;
  });
  renderActive();
}
function jumpToRecord(row) {
  byId("record-filter").value = "";
  activateTab("records");
  const card = byId(`record-${row}`);
  if (!card) return;
  card.querySelector("details").open = true;
  card.querySelector("summary").focus({preventScroll: true});
  card.scrollIntoView({block: "center"});
}

const dialog = byId("aggregate-overlay");
function openAggregate(index = null) {
  if (index !== null) {
    activeTrait = index;
    byId("trait-search").value = "";
    if (traits[index].members.length < 2) byId("trait-filter").value = "all";
    memberPage = 0;
  }
  applyTraitFilter(index !== null);
  if (!dialog.open) dialog.showModal();
}
function applyTraitFilter(scrollToActive = false) {
  const words = searchWords(byId("trait-search").value);
  const onlyShared = byId("trait-filter").value === "shared";
  filteredTraits = traitIndexes.filter(index => (!onlyShared || traits[index].members.length > 1) &&
    matches(normalized(traits[index].label), words));
  if (!filteredTraits.includes(activeTrait)) {
    activeTrait = filteredTraits[0] ?? -1;
    memberPage = 0;
  }
  traitPage = scrollToActive ? Math.max(0, Math.floor(filteredTraits.indexOf(activeTrait) / traitPageSize)) : 0;
  renderTraitList();
  renderTraitGraph();
}
function renderTraitList() {
  setText("trait-count", `${number(filteredTraits.length)} 项`);
  byId("trait-list").innerHTML = pageItems(filteredTraits, traitPage, traitPageSize).map(index => {
    const trait = traits[index];
    return `<button type="button" class="paper-item${index === activeTrait ? " active" : ""}" data-trait="${index}">
      <span class="t">${esc(trait.label)}</span><span class="m">${number(trait.members.length)} 篇论文</span>
    </button>`;
  }).join("");
  updatePager("trait", traitPage, filteredTraits.length, traitPageSize);
}
function shorten(text, limit) {
  const chars = Array.from(text);
  return chars.length > limit ? chars.slice(0, limit - 1).join("") + "…" : text;
}
function renderGraph(trait, members) {
  const height = Math.max(168, members.length * 29 + 65);
  const middle = Math.round(height / 2);
  const graph = byId("paper-graph");
  graph.setAttribute("viewBox", `0 0 960 ${height}`);
  const paths = members.map((_, index) => {
    const y = 49 + index * 29;
    return `<path class="graph-line" d="M 548 ${y} C 610 ${y}, 647 ${middle}, 707 ${middle}" fill="none"></path>`;
  }).join("");
  const nodes = members.map(([paperIndex], index) => {
    const paper = papers[paperIndex];
    const y = 49 + index * 29;
    return `<g role="button" tabindex="0" data-graph-paper="${paperIndex}" aria-label="${esc("查看论文 " + paper.title)}">
      <title>${esc(paper.title)}</title><circle class="graph-paper" cx="546" cy="${y}" r="4"/>
      <text class="graph-year" x="48" y="${y + 4}">${esc(paper.year ?? "")}</text>
      <text class="graph-label" x="65" y="${y + 4}">${esc(shorten(paper.title, 72))}</text>
      <rect x="4" y="${y - 11}" width="552" height="23" fill="transparent"/></g>`;
  }).join("");
  graph.innerHTML = `<text class="graph-header-label" x="65" y="19">论文</text><text class="graph-header-label" x="707" y="19">性状</text>
    ${paths}${nodes}
    <g><title>${esc(trait.label)}</title><rect class="graph-trait-box" x="707" y="${middle - 15}" rx="8" width="232" height="30"/>
      <circle class="graph-trait" cx="720" cy="${middle}" r="4"/>
      <text class="graph-label trait" x="731" y="${middle + 4}">${esc(shorten(trait.label, 32))}</text></g>`;
}
function supportRecords(paper, rows, paperIndex) {
  return rows.map(row => {
    const record = paper.records[row];
    const linkText = record.page ? `第 ${record.page} 页` : kindName(record.kind);
    return paperIndex === null ? recordButton(row, linkText) :
      `<button class="link-button" type="button" data-member-paper="${paperIndex}" data-member-record="${row}">${esc(linkText)}</button>`;
  }).join(" · ");
}
function renderTraitGraph() {
  const trait = traits[activeTrait];
  byId("aggregate-empty").hidden = Boolean(trait);
  byId("aggregate-result").hidden = !trait;
  if (!trait) return;
  const members = pageItems(trait.members, memberPage, memberPageSize);
  const recordTotal = trait.members.reduce((sum, entry) => sum + entry[1].length, 0);
  setText("trait-name", trait.label);
  setText("trait-members", `${number(trait.members.length)} 篇论文 · ${number(recordTotal)} 条支持记录`);
  setText("member-count", `本页 ${members.length} 篇`);
  renderGraph(trait, members);
  byId("trait-evidence-body").innerHTML = members.map(([index, rows]) => {
    const paper = papers[index];
    const record = rows.map(row => paper.records[row]).find(item => item.quote);
    return `<tr><td><button class="link-button" type="button" data-member-paper="${index}">${esc(paper.title)}</button>
      <div class="small mono">${esc(paper.id)}</div></td><td>${esc(paper.year ?? "—")}</td>
      <td>${supportRecords(paper, rows, index)}</td><td>${record ? `${pdfLink(paper, record)}<blockquote class="record-quote">${esc(record.quote)}</blockquote>` : "—"}</td></tr>`;
  }).join("");
  updatePager("member", memberPage, trait.members.length, memberPageSize);
}
function openMember(paperIndex, row = null) {
  const index = Number(paperIndex);
  dialog.close();
  byId("paper-search").value = "";
  byId("year-filter").value = "";
  filteredPapers = paperIndexes;
  paperPage = Math.floor(index / paperPageSize);
  byId("paper-list").scrollTop = 0;
  choosePaper(index);
  if (row !== null) jumpToRecord(Number(row));
  else {
    activateTab("records");
    byId("paper-head").scrollIntoView({block: "start"});
    byId("tab-records").focus({preventScroll: true});
  }
}

byId("paper-search").addEventListener("input", applyPaperFilter);
byId("year-filter").addEventListener("change", applyPaperFilter);
byId("paper-prev").addEventListener("click", () => { paperPage--; renderPaperList(true); });
byId("paper-next").addEventListener("click", () => { paperPage++; renderPaperList(true); });
byId("paper-list").addEventListener("click", event => {
  const button = event.target.closest("[data-paper]");
  if (button) {
    choosePaper(Number(button.dataset.paper));
    byId("paper-list").querySelector(`[data-paper="${button.dataset.paper}"]`).focus({preventScroll: true});
  }
});
byId("record-filter").addEventListener("change", renderActive);
byId("evidence-filter").addEventListener("input", renderActive);
byId("loci-filter").addEventListener("input", renderActive);
byId("tabs").addEventListener("click", event => {
  const button = event.target.closest("[data-tab]");
  if (button) activateTab(button.dataset.tab);
});
byId("tabs").addEventListener("keydown", event => {
  const index = tabs.indexOf(event.target);
  const shortcuts = {ArrowLeft: (index + tabs.length - 1) % tabs.length, ArrowRight: (index + 1) % tabs.length,
    Home: 0, End: tabs.length - 1};
  if (!Object.hasOwn(shortcuts, event.key)) return;
  event.preventDefault();
  const button = tabs[shortcuts[event.key]];
  activateTab(button.dataset.tab);
  button.focus();
});
byId("paper-explorer").addEventListener("click", event => {
  const record = event.target.closest("[data-jump-record]");
  if (record) jumpToRecord(Number(record.dataset.jumpRecord));
  const trait = event.target.closest("[data-open-trait]");
  if (trait) openAggregate(Number(trait.dataset.openTrait));
});
byId("dashboard-brand").addEventListener("click", event => {
  event.preventDefault();
  window.scrollTo({top: 0});
});
document.querySelectorAll("[data-open-aggregate]").forEach(button => button.addEventListener("click", event => {
  event.preventDefault();
  openAggregate();
}));
byId("close-aggregate").addEventListener("click", () => dialog.close());
dialog.addEventListener("click", event => {
  if (event.target === dialog) dialog.close();
  const trait = event.target.closest("[data-trait]");
  if (trait) {
    activeTrait = Number(trait.dataset.trait);
    memberPage = 0;
    renderTraitList();
    renderTraitGraph();
    byId("trait-list").querySelector(`[data-trait="${activeTrait}"]`).focus({preventScroll: true});
  }
  const member = event.target.closest("[data-member-paper]");
  if (member) openMember(member.dataset.memberPaper, member.dataset.memberRecord ?? null);
  const point = event.target.closest("[data-graph-paper]");
  if (point) openMember(point.dataset.graphPaper);
});
byId("paper-graph").addEventListener("keydown", event => {
  const point = event.target.closest("[data-graph-paper]");
  if (point && ["Enter", " "].includes(event.key)) {
    event.preventDefault();
    openMember(point.dataset.graphPaper);
  }
});
byId("trait-search").addEventListener("input", () => applyTraitFilter());
byId("trait-filter").addEventListener("change", () => applyTraitFilter());
byId("trait-prev").addEventListener("click", () => { traitPage--; renderTraitList(); });
byId("trait-next").addEventListener("click", () => { traitPage++; renderTraitList(); });
byId("member-prev").addEventListener("click", () => { memberPage--; renderTraitGraph(); });
byId("member-next").addEventListener("click", () => { memberPage++; renderTraitGraph(); });

function updateThemeButton() {
  const dark = document.documentElement.dataset.theme === "dark";
  const button = byId("theme-switch");
  button.innerHTML = icon(dark ? "sun" : "moon");
  button.setAttribute("aria-pressed", String(dark));
}
byId("theme-switch").addEventListener("click", () => {
  const root = document.documentElement;
  root.dataset.theme = root.dataset.theme === "dark" ? "light" : "dark";
  try { localStorage.setItem("breedtrace.theme", root.dataset.theme); } catch { /* file origin may disable storage */ }
  updateThemeButton();
});
byId("brand-logo").outerHTML = LOGO;
updateThemeButton();
staticSummary();
activateTab("records");
choosePaper(0);
