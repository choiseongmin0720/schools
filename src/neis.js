import { DEFAULT_OFFICE_CODE, NEIS_API_KEY, NEIS_BASE_URL } from "./config.js";

function buildUrl(endpoint, params) {
  const url = new URL(`${NEIS_BASE_URL}/${endpoint}`);
  // NEIS는 KEY 없이도 일부 호출이 되지만, 한도/안정성을 위해 기본 포함
  url.searchParams.set("Type", "json");
  url.searchParams.set("pIndex", "1");
  url.searchParams.set("pSize", "50");
  if (NEIS_API_KEY && NEIS_API_KEY !== "PUT_YOUR_NEIS_KEY_HERE") {
    url.searchParams.set("KEY", NEIS_API_KEY);
  }
  Object.entries(params || {}).forEach(([k, v]) => {
    if (v === undefined || v === null || String(v).trim() === "") return;
    url.searchParams.set(k, String(v));
  });
  return url.toString();
}

function pickRows(json, rootKey) {
  const root = json?.[rootKey];
  const head = Array.isArray(root) ? root.find((x) => x?.head)?.head : null;
  const result = head?.[0]?.RESULT;
  // INFO-200: 해당하는 데이터가 없습니다.
  if (result?.CODE && result.CODE !== "INFO-000") {
    if (result.CODE === "INFO-200") return [];
    throw new Error(result.MESSAGE || "API 오류");
  }
  const rows = Array.isArray(root) ? root.find((x) => x?.row)?.row : null;
  return Array.isArray(rows) ? rows : [];
}

export async function searchSchools({ query, schoolType = "all", officeCode = "" }) {
  const q = String(query || "").trim();
  if (!q) return [];

  // 학교종류: 01 유치원, 02 초, 03 중, 04 고, 05 특수, 06 각종, 07 외국인
  const kindMap = { elem: "02", middle: "03", high: "04" };
  const schulKndScNm =
    schoolType === "all" ? "" : kindMap[schoolType] ? kindMap[schoolType] : "";

  const url = buildUrl("schoolInfo", {
    SCHUL_NM: q,
    ATPT_OFCDC_SC_CODE: officeCode || DEFAULT_OFFICE_CODE || "",
    SCHUL_KND_SC_NM: schulKndScNm,
  });

  const res = await fetch(url);
  if (!res.ok) throw new Error(`네트워크 오류 (${res.status})`);
  const json = await res.json();
  const rows = pickRows(json, "schoolInfo");

  return rows.map((r) => ({
    atptOfcdcScCode: r.ATPT_OFCDC_SC_CODE,
    atptOfcdcScNm: r.ATPT_OFCDC_SC_NM,
    sdSchulCode: r.SD_SCHUL_CODE,
    schulNm: r.SCHUL_NM,
    orgRdnma: r.ORG_RDNMA,
  }));
}

export async function getMeals({ atptOfcdcScCode, sdSchulCode, ymd, fromYmd, toYmd }) {
  const url = buildUrl("mealServiceDietInfo", {
    ATPT_OFCDC_SC_CODE: atptOfcdcScCode,
    SD_SCHUL_CODE: sdSchulCode,
    // 단일 날짜 조회: MLSV_YMD
    // 기간 조회: MLSV_FROM_YMD + MLSV_TO_YMD
    MLSV_YMD: ymd,
    MLSV_FROM_YMD: fromYmd,
    MLSV_TO_YMD: toYmd,
  });

  const res = await fetch(url);
  if (!res.ok) throw new Error(`네트워크 오류 (${res.status})`);
  const json = await res.json();
  const rows = pickRows(json, "mealServiceDietInfo");

  // MLSV_YMD 동일 날짜에서 조/중/석이 여러 row로 내려옴
  return rows.map((r) => ({
    ymd: r.MLSV_YMD,
    mealCode: r.MMEAL_SC_CODE, // 1 조식, 2 중식, 3 석식
    mealName: r.MMEAL_SC_NM,
    dishName: r.DDISH_NM, // <br/> 포함
    calorie: r.CAL_INFO,
    ntrInfo: r.NTR_INFO,
  }));
}

