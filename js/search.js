'use strict';
// 매물 검색 규칙(순수 함수). app.js 가 쓰고, scraper/tests/test_site_search.py 가 node 로 시험한다.
//
// 2026-12-06 에 바로잡은 문제:
//  - 지역 드롭다운이 데모 매물용 고정 목록(LOCATIONS)과 '완전 일치'로 비교해, 수집 매물의
//    'Bekasi Kota'·'Bogor Kab.'·'Jakarta'(SMERGERS) 같은 표기는 어떤 지역을 골라도 안 나왔다.
//  - 업종 드롭다운도 데모 매물 분류(BUSINESS_TYPES)라 '세탁'(OLX 21건) 같은 실제 분류를 못 골랐다.
//  - 키워드는 입력 전체를 한 덩어리로 찾아 'cafe jakarta' 처럼 두 단어면 0건이었고,
//    한글 요약(summaryKo)·주소는 검색 대상이 아니었으며, '식당'으로는 'restoran' 을 못 찾았다.
(function (root) {
  const KO = (typeof LOCATION_KO !== 'undefined') ? LOCATION_KO : {};

  // 한인 커뮤니티(indoweb) 매물은 location 이 'Indonesia' 이고 한글 지역(locationKo)만 있다.
  const KO_TO_REGION = {
    '자카르타': 'Jakarta', '찌까랑': 'Cikarang', '끌라빠 가딩': 'Kelapa Gading',
    '탕그랑': 'Tangerang', '땅그랑': 'Tangerang', '반둥': 'Bandung', 'BSD': 'BSD',
    '브카시': 'Bekasi', '보고르': 'Bogor', '수라바야': 'Surabaya', '스마랑': 'Semarang',
    '발리': 'Bali', '메단': 'Medan', '찌비뚱': 'Cibitung', '가딩 세르퐁': 'Gading Serpong'
  };

  // SMERGERS 는 영어 방위 표기('South Jakarta')를 쓴다.
  const EN_DIRECTION = { South: 'Selatan', North: 'Utara', West: 'Barat', East: 'Timur', Central: 'Pusat' };

  // 수집처마다 다른 지역 표기를 하나의 키로 모은다.
  //   'Bekasi Kota' / 'Bekasi Kab.' → 'Bekasi',  'Kab. Badung' → 'Badung',
  //   'Special Capital Region of Jakarta' → 'Jakarta',  'South Jakarta' → 'Jakarta Selatan'
  function regionKey(l) {
    let s = String((l && l.location) || '').replace(/\s+/g, ' ').trim();
    s = s.replace(/^Kab\.\s*/i, '').replace(/\s+(Kota|Kab\.?)$/i, '').trim();
    if (/^(Special Capital Region of Jakarta|DKI Jakarta|Daerah Khusus Ibukota Jakarta)$/i.test(s)) {
      s = 'Jakarta';
    }
    const en = /^(South|North|West|East|Central) Jakarta$/i.exec(s);
    if (en) {
      const dir = en[1].charAt(0).toUpperCase() + en[1].slice(1).toLowerCase();
      s = 'Jakarta ' + EN_DIRECTION[dir];
    }
    if (!s || s === 'Indonesia') {
      const ko = l && l.locationKo;
      return (ko && KO_TO_REGION[ko]) || 'Indonesia';
    }
    return s;
  }

  // 상위 지역은 '방위가 붙은 이름'에서만 만든다('Jakarta Selatan' → 'Jakarta').
  // 첫 단어로 묶으면 'Tanjung Pinang'·'Tanjung Balai' 처럼 서로 먼 지역이 한 묶음이 된다.
  const DIRECTION_RE = /^(.+) (Selatan|Utara|Barat|Timur|Pusat|Tengah)$/;

  function parentRegion(key) {
    const m = DIRECTION_RE.exec(key);
    return m ? m[1] : null;
  }

  // 'Jakarta' 를 고르면 'Jakarta Selatan' 등 하위 지역도 함께 나온다.
  function regionMatches(selected, key) {
    return key === selected || parentRegion(key) === selected;
  }

  function regionLabel(key) {
    return KO[key] || key;
  }

  // 드롭다운 항목: 실제 매물이 있는 지역만, 매물 수 순. 하위 지역이 있으면 '자카르타 전체' 같은
  // 상위 항목 아래로 묶는다. 지역 미상은 맨 뒤.
  function buildRegionOptions(listings) {
    const own = new Map();
    listings.forEach(l => {
      const k = regionKey(l);
      own.set(k, (own.get(k) || 0) + 1);
    });
    const groups = new Map();
    own.forEach((n, k) => {
      const parent = parentRegion(k) || k;
      if (!groups.has(parent)) groups.set(parent, []);
      groups.get(parent).push(k);
    });

    const ordered = Array.from(groups.entries()).map(([parent, members]) => ({
      parent,
      members,
      total: members.reduce((n, k) => n + own.get(k), 0)
    })).sort((a, b) => {
      if (a.parent === 'Indonesia') return 1;
      if (b.parent === 'Indonesia') return -1;
      return b.total - a.total;
    });

    const options = [];
    ordered.forEach(g => {
      const children = g.members.filter(k => k !== g.parent).sort((a, b) => own.get(b) - own.get(a));
      if (!children.length) {
        options.push({ value: g.parent, label: `${regionLabel(g.parent)} (${g.total})`, count: g.total });
        return;
      }
      options.push({ value: g.parent, label: `${regionLabel(g.parent)} 전체 (${g.total})`, count: g.total });
      // <option> 앞 공백은 브라우저가 지우므로 줄바꿈 없는 공백( )으로 들여쓴다.
      children.forEach(k => options.push({
        value: k, label: `  └ ${regionLabel(k)} (${own.get(k)})`, count: own.get(k)
      }));
    });
    return options;
  }

  // 커뮤니티 매물 분류는 '한인 커뮤니티 매물 · 아파트' 처럼 글마다 꼬리가 달라 앞부분으로 묶는다.
  function categoryKey(l) {
    return String((l && l.category) || '기타').split(' · ')[0].trim() || '기타';
  }

  function buildCategoryOptions(listings) {
    const counts = new Map();
    listings.forEach(l => {
      const k = categoryKey(l);
      counts.set(k, (counts.get(k) || 0) + 1);
    });
    return Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'ko'))
      .map(([k, n]) => ({ value: k, label: `${k} (${n})`, count: n }));
  }

  // ── 키워드 ──
  // 매물 원문은 대부분 인니어·영어이고 사용자는 한글로 찾는다. 같은 묶음의 말은 서로 바꿔 찾는다.
  // 넣지 않은 말과 이유:
  //  - 짧거나 다른 단어 속에 흔한 말: kos(kosmetik), spa(space), les(sales), 마트(스마트), 집(모집), 땅(땅그랑)
  //  - 매물 종류가 아니라 '주변 시설·면적'으로 흔히 쓰이는 말: tanah·lahan(대지 면적 'luas tanah'),
  //    toko('rumah toko' = 루코), perumahan(주택단지 안의 루코), rumah sakit(근처 병원)
  // 영문·인니어 동의어는 단어 앞에서부터 맞아야 일치로 본다('resto' → 'restoran' 은 일치,
  // 'bali' → 'Baliwerti' 는 지명이라 단어 끝까지 맞아야 한다: region 묶음).
  const SYNONYM_GROUPS = [
    { terms: ['카페', '커피', 'cafe', 'café', 'kafe', 'kopi', 'coffee', 'warkop'] },
    { terms: ['식당', '레스토랑', '음식점', 'restoran', 'restaurant', 'resto', 'rumah makan', 'warung', 'warteg', 'kuliner'] },
    { terms: ['세탁', '세탁소', '빨래', 'laundry', 'binatu'] },
    { terms: ['루코', '상가', 'ruko', 'rukan', 'shophouse'] },
    { terms: ['공장', '제조', 'pabrik', 'factory', 'manufaktur', 'manufacturing'] },
    { terms: ['창고', 'gudang', 'warehouse'] },
    { terms: ['토지', '부지', 'kavling', 'tanah kosong', 'lahan kosong', 'jual tanah', 'dijual tanah'] },
    { terms: ['호텔', '숙박', '게스트하우스', 'hotel', 'penginapan', 'guest house', 'guesthouse', 'homestay', 'villa', '빌라', 'kost', 'losmen'] },
    { terms: ['미용', '미용실', '살롱', '뷰티', '이발', 'salon', 'barbershop', 'barber', 'beauty', 'kecantikan'] },
    { terms: ['병원', '의원', '클리닉', '약국', 'klinik', 'clinic', 'apotek'] },
    { terms: ['학원', '학교', '교육', 'sekolah', 'kursus', 'bimbel', 'pendidikan', 'school'] },
    { terms: ['편의점', '미니마트', '소매', 'minimarket', 'mini market', 'retail', 'grosir', 'sembako'] },
    { terms: ['헬스', '피트니스', 'gym', 'fitness'] },
    { terms: ['세차', 'cuci mobil', 'car wash', 'carwash', 'cuci motor'] },
    { terms: ['정비', '카센터', 'bengkel'] },
    { terms: ['사무실', '오피스', 'kantor', 'office'] },
    { terms: ['아파트', 'apartemen', 'apartment', 'apartement'] },
    { terms: ['주택', 'rumah tinggal'] },
    { terms: ['프랜차이즈', '가맹', 'franchise', 'waralaba', 'kemitraan'] },
    { terms: ['농장', '농업', '축산', 'peternakan', 'pertanian', 'perkebunan', 'farm'] },
    { terms: ['주유소', 'spbu'] },
    { terms: ['물류', '운송', 'logistik', 'ekspedisi', 'logistics'] },
    { region: true, terms: ['자카르타', 'jakarta', 'jkt'] },
    { region: true, terms: ['브카시', 'bekasi'] },
    { region: true, terms: ['탕그랑', '땅그랑', 'tangerang'] },
    { region: true, terms: ['데포', '데폭', 'depok'] },
    { region: true, terms: ['보고르', 'bogor'] },
    { region: true, terms: ['반둥', 'bandung'] },
    { region: true, terms: ['수라바야', 'surabaya'] },
    { region: true, terms: ['발리', 'bali'] },
    { region: true, terms: ['찌까랑', 'cikarang'] },
    { region: true, terms: ['까라왕', 'karawang'] },
    { region: true, terms: ['스마랑', 'semarang'] },
    { region: true, terms: ['메단', 'medan'] },
    { region: true, terms: ['족자', '족자카르타', 'yogyakarta', 'jogja', 'yogya'] },
    { region: true, terms: ['세르퐁', 'serpong'] },
    { region: true, terms: ['끌라빠가딩', 'kelapa gading'] }
  ];

  function normalize(s) {
    return String(s == null ? '' : s).normalize('NFKC').toLowerCase();
  }

  const escapeRe = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

  // 한글 등은 부분 일치, 라틴 문자 말은 단어 경계에서 시작해야 일치(지명은 단어 끝까지).
  function makeMatcher(term, whole) {
    if (!/^[a-z0-9 &'.-]+$/.test(term)) return h => h.indexOf(term) !== -1;
    const re = new RegExp('(?:^|[^\\p{L}\\p{N}])' + escapeRe(term) + (whole ? '(?![\\p{L}\\p{N}])' : ''), 'u');
    return h => re.test(h);
  }

  const SYN_INDEX = new Map();
  SYNONYM_GROUPS.forEach(group => {
    const terms = group.terms.map(normalize);
    const matchers = terms.map(t => makeMatcher(t, !!group.region));
    terms.forEach(t => SYN_INDEX.set(t, matchers));
  });

  // 공백·쉼표로 나누고 단어 앞뒤의 문장부호를 뗀다. 모든 단어가 들어 있어야 일치(AND).
  function tokenize(query) {
    return normalize(query)
      .split(/[\s,]+/)
      .map(t => t.replace(/^[^\p{L}\p{N}&]+|[^\p{L}\p{N}&]+$/gu, ''))
      .filter(Boolean);
  }

  // 시설·요약에 붙는 면적 줄('토지 면적 120m²', '건물 120m²', '면적/방: …')은 매물 종류가 아니다.
  // 검색 대상에 넣으면 '토지'로 찾을 때 루코 대부분이 걸린다.
  const AREA_LINE_RE = /^(토지|건물|대지)\s*(면적)?\s*[\d.,]|^면적/;

  const HAY = new WeakMap();

  function haystack(l) {
    let h = HAY.get(l);
    if (h == null) {
      const key = regionKey(l);
      const lines = v => (Array.isArray(v) ? v : (v ? [v] : []))
        .filter(t => !AREA_LINE_RE.test(String(t).trim())).join(' \n ');
      h = normalize([
        l.title, l.location, l.locationKo, key, KO[key], l.address,
        l.category, l.description, l.badge, l.source, l.dealLabel, l.sellReason,
        lines(l.summaryKo), lines(l.facilities)
      ].filter(Boolean).join(' \n '));
      HAY.set(l, h);
    }
    return h;
  }

  function matchesKeyword(l, query) {
    const tokens = Array.isArray(query) ? query : tokenize(query);
    if (!tokens.length) return true;
    const h = haystack(l);
    return tokens.every(t => {
      const matchers = SYN_INDEX.get(t);
      return matchers ? matchers.some(m => m(h)) : h.indexOf(t) !== -1;
    });
  }

  // 게시 시각: 원문 게시일, 직접 등록 매물은 등록 시각(id = Date.now()). 모르면 NaN.
  function listingTime(l) {
    const posted = l && l.postedAt ? Date.parse(l.postedAt) : NaN;
    if (!isNaN(posted)) return posted;
    if (l && typeof l.id === 'number' && l.id > 1e12) return l.id;
    return NaN;
  }

  // 최신순: 게시일을 아는 매물을 게시일 순으로 먼저, 모르는 매물(99.co·SMERGERS)은 그 뒤에
  // 소스 수집 시각 순으로 둔다. 예전에는 수집 시각을 게시일처럼 써서 마지막에 수집된 소스의
  // 매물이 몇 년 전 글까지 전부 1페이지를 차지했다.
  function compareLatest(a, b, sourceUpdatedAt) {
    const ta = listingTime(a);
    const tb = listingTime(b);
    const da = !isNaN(ta);
    const db = !isNaN(tb);
    if (da && db) return tb - ta;
    if (da !== db) return da ? -1 : 1;
    const ua = Date.parse(sourceUpdatedAt ? sourceUpdatedAt(a) : '') || 0;
    const ub = Date.parse(sourceUpdatedAt ? sourceUpdatedAt(b) : '') || 0;
    return ub - ua;
  }

  function sourcePrefix(l) {
    const m = /^([a-z]+-)/.exec(String(l && l.id));
    return m ? m[1] : 'manual';
  }

  const api = {
    regionKey, parentRegion, regionMatches, regionLabel, buildRegionOptions,
    categoryKey, buildCategoryOptions,
    tokenize, matchesKeyword, listingTime, compareLatest, sourcePrefix, SYNONYM_GROUPS
  };
  root.MnaSearch = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
