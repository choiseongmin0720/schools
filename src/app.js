import { cached } from "./cache.js";
import { getMeals, searchSchools } from "./neis.js";
import {
  clearRecentSchools,
  getFavoriteSchools,
  getPrefs,
  getRecentSchools,
  getTheme,
  isFavoriteSchool,
  pushRecentSchool,
  setPrefs,
  setTheme,
  toggleFavoriteSchool,
} from "./storage.js";
import { addDays, debounce, escapeHtml, formatYmd, fromDateInputValue, toDateInputValue, toYmd } from "./utils.js";

const viewEl = document.getElementById("view");
const themeBtn = document.getElementById("toggleThemeBtn");

function setHtml(html) {
  viewEl.innerHTML = html;
}

function showMenuModal({ title, subtitle, items }) {
  const existing = document.getElementById("menuModal");
  if (existing) existing.remove();

  const modal = document.createElement("div");
  modal.id = "menuModal";
  modal.className = "modal";
  modal.innerHTML = `
    <div class="modal__backdrop" data-action="close"></div>
    <div class="modal__panel panel">
      <div class="modal__header">
        <div>
          <div class="modal__title">${escapeHtml(title || "")}</div>
          <div class="modal__subtitle muted">${escapeHtml(subtitle || "")}</div>
        </div>
        <button class="btn btn--ghost" type="button" data-action="close">닫기</button>
      </div>
      <div class="modal__body">
        ${
          Array.isArray(items) && items.length
            ? `<ul class="menu">${items.map((m) => `<li>${escapeHtml(m)}</li>`).join("")}</ul>`
            : `<div class="notice">급식 정보가 없습니다</div>`
        }
      </div>
    </div>
  `;
  document.body.appendChild(modal);

  const close = () => modal.remove();
  modal.querySelectorAll('[data-action="close"]').forEach((el) => el.addEventListener("click", close));
  window.addEventListener(
    "keydown",
    (e) => {
      if (e.key === "Escape") close();
    },
    { once: true }
  );
}

function route() {
  const hash = location.hash || "#/";
  const [path, queryString] = hash.split("?");
  const query = new URLSearchParams(queryString || "");
  return { path, query };
}

function nav(to) {
  location.hash = to;
}

function renderSkeleton() {
  setHtml(`
    <div class="grid">
      <div class="skeleton"></div>
      <div class="skeleton"></div>
      <div class="skeleton"></div>
    </div>
  `);
}

function renderError(message, retryHash) {
  setHtml(`
    <div class="panel section">
      <h2>오류</h2>
      <div class="notice">${escapeHtml(message)}</div>
      <div class="row" style="margin-top:12px">
        <button class="btn btn--primary" id="retryBtn" type="button">재시도</button>
        <a class="btn btn--ghost" href="#/">홈</a>
      </div>
    </div>
  `);
  document.getElementById("retryBtn")?.addEventListener("click", () => nav(retryHash || "#/"));
}

function applyTheme(theme) {
  const next = theme === "dark" ? "dark" : "";
  if (next) document.documentElement.setAttribute("data-theme", "dark");
  else document.documentElement.removeAttribute("data-theme");
  setTheme(next);
}

function toggleTheme() {
  const cur = getTheme();
  applyTheme(cur === "dark" ? "" : "dark");
}

function mealTypeLabel(code) {
  if (String(code) === "1") return "조식";
  if (String(code) === "2") return "중식";
  if (String(code) === "3") return "석식";
  return "급식";
}

function parseMenu(dishName, hideAllergyNumbers) {
  if (!dishName) return [];
  const raw = String(dishName)
    .replaceAll("<br/>", "\n")
    .replaceAll("<br />", "\n")
    .replaceAll("<br>", "\n");
  let lines = raw
    .split("\n")
    .map((s) => s.trim())
    .filter(Boolean);
  if (hideAllergyNumbers) {
    // "김치(9.13)" 같은 숫자 표기 제거
    lines = lines.map((s) => s.replaceAll(/\((?:\d+\.?)+\)/g, "").trim());
  }
  return lines;
}

function startOfWeekMonday(date) {
  const d = new Date(date);
  const day = d.getDay(); // 0 Sun ... 6 Sat
  const diff = (day + 6) % 7; // Mon=0 ... Sun=6
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - diff);
  return d;
}

function dayLabel(date) {
  const labels = ["일", "월", "화", "수", "목", "금", "토"];
  return labels[date.getDay()];
}

function schoolKey(s) {
  return `${s.atptOfcdcScCode}:${s.sdSchulCode}`;
}

function renderSchoolCard(s, { showFav = true } = {}) {
  const fav = isFavoriteSchool(s.sdSchulCode);
  return `
    <div class="card">
      <div class="row row--between">
        <div style="min-width: 240px">
          <h3>${escapeHtml(s.schulNm)}</h3>
          <p>${escapeHtml(s.orgRdnma || "")}</p>
          <p class="kicker">${escapeHtml(s.atptOfcdcScNm || "")}</p>
        </div>
        <div class="row">
          <button class="btn btn--primary" data-action="open-school" data-school="${escapeHtml(
            encodeURIComponent(JSON.stringify(s))
          )}" type="button">급식 보기</button>
          ${
            showFav
              ? `<button class="btn ${fav ? "" : "btn--ghost"}" data-action="toggle-fav" data-school="${escapeHtml(
                  encodeURIComponent(JSON.stringify(s))
                )}" type="button">${fav ? "★ 즐겨찾기" : "☆ 즐겨찾기"}</button>`
              : ""
          }
        </div>
      </div>
    </div>
  `;
}

function bindSchoolCardActions(rootEl = document) {
  rootEl.querySelectorAll('[data-action="open-school"]').forEach((btn) => {
    btn.addEventListener("click", () => {
      const s = JSON.parse(decodeURIComponent(btn.getAttribute("data-school")));
      pushRecentSchool(s);
      nav(`#/meal?school=${encodeURIComponent(schoolKey(s))}&name=${encodeURIComponent(s.schulNm)}&office=${encodeURIComponent(s.atptOfcdcScCode)}`);
    });
  });
  rootEl.querySelectorAll('[data-action="toggle-fav"]').forEach((btn) => {
    btn.addEventListener("click", () => {
      const s = JSON.parse(decodeURIComponent(btn.getAttribute("data-school")));
      const nowFav = toggleFavoriteSchool(s);
      btn.textContent = nowFav ? "★ 즐겨찾기" : "☆ 즐겨찾기";
      btn.classList.toggle("btn--ghost", !nowFav);
      // 즐겨찾기 섹션이 있는 화면이면 리렌더
      if ((location.hash || "").startsWith("#/")) render();
    });
  });
}

async function renderHome() {
  const recent = getRecentSchools();
  const favorites = getFavoriteSchools();
  setHtml(`
    <div class="grid">
      <div class="panel hero">
        <h1>학교 급식, 날짜별로 바로 확인</h1>
        <p>학교명을 검색하고 조식/중식/석식을 한눈에 보세요.</p>
      </div>

      <div class="panel section">
        <h2>학교 검색</h2>
        <div class="grid">
          <div class="row">
            <div class="field" style="flex: 1; min-width: 220px">
              <div class="label">학교명</div>
              <input id="schoolQuery" type="text" placeholder="예) 배화여자고등학교" autocomplete="off" />
            </div>
            <div class="field" style="min-width: 160px">
              <div class="label">학교 유형</div>
              <select id="schoolType">
                <option value="all">전체</option>
                <option value="elem">초등학교</option>
                <option value="middle">중학교</option>
                <option value="high">고등학교</option>
              </select>
            </div>
            <div style="align-self: end">
              <button id="searchBtn" class="btn btn--primary" type="button">검색</button>
            </div>
          </div>
          <div class="notice">
            검색 결과가 안 나오면 학교명을 더 정확히 입력하거나, 다른 표기로 시도해보세요.
          </div>
        </div>
      </div>

      <div class="grid grid--2">
        <div class="panel section">
          <div class="row row--between">
            <h2>최근 조회</h2>
            <button id="clearRecentBtn" class="btn btn--ghost" type="button">지우기</button>
          </div>
          <div id="recentList" class="list">
            ${
              recent.length
                ? recent.map((s) => renderSchoolCard(s)).join("")
                : `<div class="notice">아직 최근 조회 기록이 없어요.</div>`
            }
          </div>
        </div>

        <div class="panel section">
          <h2>즐겨찾기</h2>
          <div id="favList" class="list">
            ${
              favorites.length
                ? favorites.map((s) => renderSchoolCard(s)).join("")
                : `<div class="notice">즐겨찾기한 학교가 없어요.</div>`
            }
          </div>
        </div>
      </div>
    </div>
  `);

  const qEl = document.getElementById("schoolQuery");
  const tEl = document.getElementById("schoolType");
  const search = () => {
    const q = qEl.value.trim();
    const t = tEl.value;
    if (!q) return;
    nav(`#/search?q=${encodeURIComponent(q)}&type=${encodeURIComponent(t)}`);
  };
  document.getElementById("searchBtn")?.addEventListener("click", search);
  qEl.addEventListener("keydown", (e) => {
    if (e.key === "Enter") search();
  });

  document.getElementById("clearRecentBtn")?.addEventListener("click", () => {
    clearRecentSchools();
    render();
  });

  bindSchoolCardActions(document);
}

async function renderSearch() {
  const { query } = route();
  const q = query.get("q") || "";
  const type = query.get("type") || "all";

  setHtml(`
    <div class="panel section">
      <div class="row row--between">
        <div>
          <div class="kicker">검색 결과</div>
          <h2 style="margin:6px 0 0; color: var(--text); text-transform:none; letter-spacing:0">
            “${escapeHtml(q)}”
          </h2>
        </div>
        <a class="btn btn--ghost" href="#/">홈으로</a>
      </div>
      <div class="row" style="margin-top: 12px">
        <input id="schoolQuery" type="text" value="${escapeHtml(q)}" style="flex:1; min-width: 220px" />
        <select id="schoolType" style="min-width: 160px">
          <option value="all" ${type === "all" ? "selected" : ""}>전체</option>
          <option value="elem" ${type === "elem" ? "selected" : ""}>초등학교</option>
          <option value="middle" ${type === "middle" ? "selected" : ""}>중학교</option>
          <option value="high" ${type === "high" ? "selected" : ""}>고등학교</option>
        </select>
        <button id="searchBtn" class="btn btn--primary" type="button">검색</button>
      </div>
    </div>

    <div class="panel section" style="margin-top: 14px">
      <h2>학교 목록</h2>
      <div id="results" class="list">
        <div class="skeleton"></div>
        <div class="skeleton"></div>
      </div>
    </div>
  `);

  const resultsEl = document.getElementById("results");
  const load = async (qq, tt) => {
    resultsEl.innerHTML = `<div class="skeleton"></div><div class="skeleton"></div>`;
    try {
      const schools = await cached(
        `schools:${tt}:${qq}`,
        () => searchSchools({ query: qq, schoolType: tt }),
        1000 * 60 * 10
      );
      if (!schools.length) {
        resultsEl.innerHTML = `<div class="notice">검색 결과가 없습니다.</div>`;
        return;
      }
      resultsEl.innerHTML = schools.map((s) => renderSchoolCard(s)).join("");
      bindSchoolCardActions(resultsEl);
    } catch (e) {
      resultsEl.innerHTML = `<div class="notice">불러오기 실패: ${escapeHtml(e?.message || "오류")}</div>`;
    }
  };

  await load(q, type);

  const qEl = document.getElementById("schoolQuery");
  const tEl = document.getElementById("schoolType");
  const doSearch = () => {
    const qq = qEl.value.trim();
    const tt = tEl.value;
    if (!qq) return;
    nav(`#/search?q=${encodeURIComponent(qq)}&type=${encodeURIComponent(tt)}`);
  };
  document.getElementById("searchBtn")?.addEventListener("click", doSearch);
  qEl.addEventListener("keydown", (e) => {
    if (e.key === "Enter") doSearch();
  });

  // 자동완성 느낌의 "즉시 검색" (옵션)
  const live = debounce(() => {
    const qq = qEl.value.trim();
    if (qq.length < 2) return;
    load(qq, tEl.value);
  }, 350);
  qEl.addEventListener("input", live);
  tEl.addEventListener("change", () => load(qEl.value.trim(), tEl.value));
}

async function renderMeal() {
  const { query } = route();
  const schoolKeyParam = query.get("school") || "";
  const name = query.get("name") || "";
  const office = query.get("office") || "";
  const [atptOfcdcScCode, sdSchulCode] = schoolKeyParam.split(":");
  if (!atptOfcdcScCode || !sdSchulCode) {
    renderError("학교 정보가 올바르지 않습니다.", "#/");
    return;
  }

  const today = new Date();
  const selected = fromDateInputValue(query.get("date")) || today;
  const weekStart = startOfWeekMonday(selected);
  // 주간 표시: 토/일 제외 (월~금)
  const weekEnd = addDays(weekStart, 4);
  const fromYmd = toYmd(weekStart);
  const toYmdValue = toYmd(weekEnd);

  const prefs = getPrefs();

  setHtml(`
    <div class="panel section">
      <div class="row row--between">
        <div>
          <div class="kicker">${escapeHtml(office || "")}</div>
          <div style="font-size:18px; font-weight: 850; letter-spacing:-0.02em">
            ${escapeHtml(name || "학교")}
          </div>
          <div class="muted">
            ${escapeHtml(formatYmd(fromYmd))} ~ ${escapeHtml(formatYmd(toYmdValue))}
          </div>
        </div>
        <div class="row">
          <a class="btn btn--ghost" href="#/search?q=${encodeURIComponent(name)}">학교 다시 찾기</a>
          <button id="favBtn" class="btn" type="button">${isFavoriteSchool(sdSchulCode) ? "★ 즐겨찾기" : "☆ 즐겨찾기"}</button>
        </div>
      </div>

      <div class="row" style="margin-top: 12px">
        <button id="prevWeekBtn" class="btn" type="button">이전 주</button>
        <input id="dateInput" type="date" value="${escapeHtml(toDateInputValue(selected))}" />
        <button id="nextWeekBtn" class="btn" type="button">다음 주</button>
        <span class="pill" style="margin-left: auto">
          <label class="row" style="gap: 8px; cursor: pointer">
            <input id="hideAllergy" type="checkbox" ${prefs.hideAllergyNumbers ? "checked" : ""} />
            <span class="muted">알레르기 숫자 숨김</span>
          </label>
        </span>
      </div>
    </div>

    <div class="panel section" style="margin-top: 14px">
      <h2>주간 급식</h2>
      <div id="mealWrap">
        <div class="skeleton" style="min-height: 220px"></div>
      </div>
    </div>
  `);

  const mealWrap = document.getElementById("mealWrap");

  const loadMeals = async () => {
    mealWrap.innerHTML = `<div class="skeleton" style="min-height: 220px"></div>`;
    try {
      const rows = await cached(
        `mealsWeek:${atptOfcdcScCode}:${sdSchulCode}:${fromYmd}-${toYmdValue}:${prefs.hideAllergyNumbers ? "h" : "s"}`,
        () => getMeals({ atptOfcdcScCode, sdSchulCode, fromYmd, toYmd: toYmdValue }),
        1000 * 60 * 5
      );

      // ymd -> mealCode -> row
      const byDay = new Map();
      for (const r of rows) {
        const y = String(r.ymd);
        if (!byDay.has(y)) byDay.set(y, new Map());
        byDay.get(y).set(String(r.mealCode), r);
      }

      const days = Array.from({ length: 5 }, (_, i) => addDays(weekStart, i));
      const codes = ["1", "2", "3"];

      const calCells = days
        .map((d) => {
          const y = toYmd(d);
          const map = byDay.get(y) || new Map();
          const isToday = toYmd(new Date()) === y;

          const mealBlocks = codes
            .map((c) => {
              const r = map.get(c);
              const menu = parseMenu(r?.dishName, prefs.hideAllergyNumbers);
              const preview = menu.slice(0, 4);
              const hasMeal = Boolean(r && menu.length);
              const encodedAll = encodeURIComponent(
                JSON.stringify({
                  title: `${formatYmd(y)} (${dayLabel(d)}) · ${mealTypeLabel(c)}`,
                  subtitle: name || "학교",
                  items: menu,
                })
              );
              return `
                <div class="weekCal__meal ${hasMeal ? "weekCal__meal--has" : "weekCal__meal--empty"}">
                  <div class="weekCal__mealHead">
                    <div class="weekCal__mealLabel">${mealTypeLabel(c)}</div>
                    ${
                      menu.length > preview.length
                        ? `<button class="weekCal__more" type="button" data-action="open-menu" data-menu="${escapeHtml(
                            encodedAll
                          )}">더보기</button>`
                        : ""
                    }
                  </div>
                  ${
                    r && menu.length
                      ? `<ul class="weekCal__menu">${preview
                          .map((m) => `<li>${escapeHtml(m)}</li>`)
                          .join("")}</ul>`
                      : `<div class="weekCal__empty muted">없음</div>`
                  }
                </div>
              `;
            })
            .join("");

          return `
            <div class="weekCal__cell ${isToday ? "weekCal__cell--today" : ""}">
              <div class="weekCal__cellHeader">
                <div class="weekCal__dow">${escapeHtml(dayLabel(d))}</div>
                <div class="weekCal__date">${escapeHtml(formatYmd(y))}</div>
              </div>
              <div class="weekCal__meals">
                ${mealBlocks}
              </div>
            </div>
          `;
        })
        .join("");

      mealWrap.innerHTML = `
        <div class="notice" style="margin-bottom: 10px">
          주간 급식 캘린더(월~금). 메뉴가 길면 “더보기”로 전체를 확인하세요.
        </div>
        <div class="weekCal">
          ${calCells}
        </div>
      `;

      mealWrap.querySelectorAll('[data-action="open-menu"]').forEach((btn) => {
        btn.addEventListener("click", () => {
          const payload = JSON.parse(decodeURIComponent(btn.getAttribute("data-menu")));
          showMenuModal(payload);
        });
      });
    } catch (e) {
      mealWrap.innerHTML = `<div class="notice">불러오기 실패: ${escapeHtml(e?.message || "오류")}</div>`;
    }
  };

  await loadMeals();

  document.getElementById("prevWeekBtn")?.addEventListener("click", () => {
    const d = addDays(weekStart, -7);
    nav(
      `#/meal?school=${encodeURIComponent(schoolKeyParam)}&name=${encodeURIComponent(name)}&office=${encodeURIComponent(
        office
      )}&date=${encodeURIComponent(toDateInputValue(d))}`
    );
  });
  document.getElementById("nextWeekBtn")?.addEventListener("click", () => {
    const d = addDays(weekStart, 7);
    nav(
      `#/meal?school=${encodeURIComponent(schoolKeyParam)}&name=${encodeURIComponent(name)}&office=${encodeURIComponent(
        office
      )}&date=${encodeURIComponent(toDateInputValue(d))}`
    );
  });
  document.getElementById("dateInput")?.addEventListener("change", (e) => {
    const d = fromDateInputValue(e.target.value);
    if (!d) return;
    nav(
      `#/meal?school=${encodeURIComponent(schoolKeyParam)}&name=${encodeURIComponent(name)}&office=${encodeURIComponent(
        office
      )}&date=${encodeURIComponent(toDateInputValue(d))}`
    );
  });

  document.getElementById("hideAllergy")?.addEventListener("change", (e) => {
    const next = { ...getPrefs(), hideAllergyNumbers: Boolean(e.target.checked) };
    setPrefs(next);
    render();
  });

  document.getElementById("favBtn")?.addEventListener("click", () => {
    const school = {
      atptOfcdcScCode,
      atptOfcdcScNm: office,
      sdSchulCode,
      schulNm: name,
      orgRdnma: "",
    };
    const nowFav = toggleFavoriteSchool(school);
    document.getElementById("favBtn").textContent = nowFav ? "★ 즐겨찾기" : "☆ 즐겨찾기";
  });
}

async function render() {
  const { path } = route();
  try {
    if (path === "#/" || path === "#") return await renderHome();
    if (path === "#/search") return await renderSearch();
    if (path === "#/meal") return await renderMeal();
    setHtml(`
      <div class="panel section">
        <h2>페이지 없음</h2>
        <div class="notice">요청하신 페이지를 찾을 수 없습니다.</div>
        <div style="margin-top: 12px"><a class="btn btn--primary" href="#/">홈으로</a></div>
      </div>
    `);
  } catch (e) {
    renderError(e?.message || "알 수 없는 오류", "#/");
  }
}

// init
applyTheme(getTheme());
themeBtn?.addEventListener("click", toggleTheme);
window.addEventListener("hashchange", render);
render();

