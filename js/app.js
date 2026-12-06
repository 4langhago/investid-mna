'use strict';

// ===== STATE =====
// PRICE_RANGE_MAX 는 db.js 에 정의돼 있다(admin.html 은 app.js 없이 db.js 만 쓴다).
// 검색 규칙(지역·업종 묶기, 키워드 동의어)은 js/search.js(MnaSearch) 에 있다.
const S = window.MnaSearch;
const PAGE_SIZE = 48;
const ALL_REGIONS = '전체 지역';
const ALL_TYPES = '전체 업종';

const state = {
  filter: {
    keyword: '',
    location: ALL_REGIONS,   // MnaSearch.regionKey 값('Jakarta', 'Bekasi' …)
    category: 'all',
    businessType: ALL_TYPES, // MnaSearch.categoryKey 값
    maxPrice: PRICE_RANGE_MAX,
    koreanOnly: false
  },
  sort: 'latest',
  listings: [],
  visible: PAGE_SIZE,
  mapOpen: false
};

// 수집처별 마지막 수집 시각. 각 *_data.js 가 정의한다(없으면 그 소스는 표시하지 않는다).
// 최상위 const 는 window 속성이 아니라서 이름으로 꺼낼 수 없어 하나씩 typeof 로 확인한다.
const SOURCE_INFO = {
  'live-': { name: '99.co 루코', updatedAt: typeof LIVE_LISTINGS_UPDATED_AT !== 'undefined' ? LIVE_LISTINGS_UPDATED_AT : null },
  'olx-': { name: 'OLX 사업체', updatedAt: typeof OLX_LISTINGS_UPDATED_AT !== 'undefined' ? OLX_LISTINGS_UPDATED_AT : null },
  'smg-': { name: 'SMERGERS', updatedAt: typeof SMERGERS_LISTINGS_UPDATED_AT !== 'undefined' ? SMERGERS_LISTINGS_UPDATED_AT : null },
  'biz-': { name: 'tempat-usaha', updatedAt: typeof BUSINESS_LISTINGS_UPDATED_AT !== 'undefined' ? BUSINESS_LISTINGS_UPDATED_AT : null },
  'iw-': { name: '한인 커뮤니티', updatedAt: typeof COMMUNITY_LISTINGS_UPDATED_AT !== 'undefined' ? COMMUNITY_LISTINGS_UPDATED_AT : null }
};
// 이보다 오래 갱신되지 않은 소스는 화면에 '갱신 지연'으로 표시한다.
const STALE_DAYS = 3;

// ===== MAP STATE =====
let mainMap = null;
let mapMarkers = [];
let modalMapInstance = null;
let modalMapMarker = null;

// ===== MARKER COLORS =====
const MARKER_COLORS = {
  bisnis: '#CE1126',
  ruko:   '#2563eb',
  properti: '#16a34a'
};

function createMarkerIcon(color) {
  return L.divIcon({
    className: '',
    html: `<div style="
      width:20px;height:20px;border-radius:50%;
      background:${color};border:2px solid #fff;
      box-shadow:0 2px 6px rgba(0,0,0,.35);
    "></div>`,
    iconSize: [20, 20],
    iconAnchor: [10, 10]
  });
}

// ===== DOM REFS =====
const $ = id => document.getElementById(id);
const searchInput = $('searchInput');
const locationSelect = $('locationSelect');
const businessTypeSelect = $('businessTypeSelect');
const sortSelect = $('sortSelect');
const listingsGrid = $('listingsGrid');
const resultCount = $('resultCount');
const c2cWarning = $('c2cWarning');
const modalOverlay = $('modalOverlay');

// ===== INIT =====
async function init() {
  bindEvents();
  showLoading(true);
  const data = await fetchListings({});
  state.listings = data;
  showLoading(false);
  populateSelects();
  readUrlState();
  render();
  updateCatCounts();
  updateStatsBar();
  renderSourceFreshness();
  initMainMap();
}

function updateStatsBar() {
  const all = state.listings;
  const regions = new Set(all.map(S.regionKey).filter(k => k !== 'Indonesia')).size;
  $('statTotal').textContent = all.length;
  $('statMa').textContent = all.filter(l => l.type === 'bisnis').length;
  $('statProp').textContent = all.filter(l => l.type === 'properti' || l.type === 'ruko').length;
  $('statC2c').textContent = all.filter(l => l.c2c).length;
  $('statRegion').textContent = regions;
}

function formatDay(iso) {
  const t = Date.parse(iso);
  if (isNaN(t)) return '';
  const d = new Date(t);
  return `${d.getMonth() + 1}/${d.getDate()}`;
}

// 소스별 매물 수와 마지막 수집일. 수집이 막힌 소스는 데이터가 멈춰 있으므로 숨기지 않고 알린다.
function renderSourceFreshness() {
  const box = $('sourceFreshness');
  if (!box) return;
  const counts = {};
  state.listings.forEach(l => {
    const p = S.sourcePrefix(l);
    counts[p] = (counts[p] || 0) + 1;
  });
  const now = Date.now();
  const items = Object.keys(SOURCE_INFO).filter(p => counts[p]).map(p => {
    const info = SOURCE_INFO[p];
    const t = Date.parse(info.updatedAt);
    const stale = isNaN(t) || (now - t) > STALE_DAYS * 86400000;
    const when = isNaN(t) ? '갱신일 모름' : `${formatDay(info.updatedAt)} 수집`;
    return `<span class="source-chip${stale ? ' stale' : ''}" title="${stale ? `${STALE_DAYS}일 넘게 갱신되지 않았습니다` : ''}">`
      + `${escapeHtml(info.name)} ${counts[p]}건 · ${when}${stale ? ' ⚠' : ''}</span>`;
  });
  if (counts.manual) items.push(`<span class="source-chip">직접 등록 ${counts.manual}건</span>`);
  box.innerHTML = items.length ? `<span class="source-label">수집처</span>${items.join('')}` : '';
}

function showLoading(on) {
  const el = $('loadingSpinner');
  el.classList.toggle('visible', on);
  listingsGrid.style.display = on ? 'none' : '';
}

function fillSelect(sel, firstLabel, firstValue, options) {
  sel.innerHTML = '';
  const first = document.createElement('option');
  first.value = firstValue;
  first.textContent = firstLabel;
  sel.appendChild(first);
  options.forEach(o => {
    const opt = document.createElement('option');
    opt.value = o.value;
    opt.textContent = o.label;
    sel.appendChild(opt);
  });
}

// 드롭다운은 실제 매물에 있는 지역·업종으로 만든다(고정 목록과 표기가 달라 비어 있던 문제).
function populateSelects() {
  const regionOptions = S.buildRegionOptions(state.listings);
  [locationSelect, $('sidebarLocation')].forEach(sel =>
    fillSelect(sel, `전체 지역 (${state.listings.length})`, ALL_REGIONS, regionOptions));
  fillSelect(businessTypeSelect, '전체 업종', ALL_TYPES, S.buildCategoryOptions(state.listings));
}

// ===== URL 상태 =====
// 검색 조건을 주소에 남겨 새로고침·공유해도 같은 결과가 나오게 한다.
function readUrlState() {
  const p = new URLSearchParams(location.search);
  const hasOption = (sel, v) => Array.from(sel.options).some(o => o.value === v);
  if (p.get('q')) {
    state.filter.keyword = p.get('q');
    searchInput.value = p.get('q');
  }
  if (p.get('region') && hasOption(locationSelect, p.get('region'))) {
    state.filter.location = p.get('region');
  }
  if (p.get('type') && hasOption(businessTypeSelect, p.get('type'))) {
    state.filter.businessType = p.get('type');
  }
  if (['bisnis', 'ruko', 'properti', 'c2c'].includes(p.get('cat'))) {
    state.filter.category = p.get('cat');
  }
  // 슬라이더 범위·눈금 밖의 값(?max=500000)은 브라우저가 맞춰 준 값을 다시 읽어 표시와 필터를 일치시킨다.
  const max = parseInt(p.get('max'), 10);
  if (max > 0 && max < PRICE_RANGE_MAX) {
    $('priceRange').value = max;
    state.filter.maxPrice = Number($('priceRange').value);
  }
  if (p.get('ko') === '1') state.filter.koreanOnly = true;
  if (p.get('sort') && hasOption(sortSelect, p.get('sort'))) state.sort = p.get('sort');
  syncControls();
}

const URL_KEYS = ['q', 'region', 'type', 'cat', 'max', 'ko', 'sort'];

// 가격 슬라이더를 끌면 render() 가 수백 번 불린다. replaceState 를 매번 부르면 Safari 가
// 100회/10초 초과 시 SecurityError 를 던져 목록 갱신까지 멈추므로, 모아서 한 번 쓰고 실패는 무시한다.
// utm_* 같은 다른 파라미터는 그대로 둔다.
function writeUrlState() {
  const f = state.filter;
  const p = new URLSearchParams(location.search);
  URL_KEYS.forEach(k => p.delete(k));
  if (f.keyword) p.set('q', f.keyword);
  if (f.location !== ALL_REGIONS) p.set('region', f.location);
  if (f.businessType !== ALL_TYPES) p.set('type', f.businessType);
  if (f.category !== 'all') p.set('cat', f.category);
  if (f.maxPrice < PRICE_RANGE_MAX) p.set('max', String(f.maxPrice));
  if (f.koreanOnly) p.set('ko', '1');
  if (state.sort !== 'latest') p.set('sort', state.sort);
  const qs = p.toString();
  const url = location.pathname + (qs ? '?' + qs : '') + location.hash;
  if (url !== location.pathname + location.search + location.hash) {
    try {
      history.replaceState(null, '', url);
    } catch (e) {
      // 주소 갱신 실패는 검색 결과와 무관하다
    }
  }
}

const scheduleUrlWrite = debounce(writeUrlState, 300);

function syncControls() {
  const f = state.filter;
  searchInput.value = f.keyword;
  locationSelect.value = f.location;
  $('sidebarLocation').value = f.location;
  businessTypeSelect.value = f.businessType;
  sortSelect.value = state.sort;
  $('priceRange').value = f.maxPrice;
  $('priceDisplay').textContent = formatPriceLabel(f.maxPrice);
  $('koreanOnlyToggle').checked = f.koreanOnly;
  document.querySelectorAll('.cat-btn').forEach(b =>
    b.classList.toggle('active', b.dataset.cat === f.category));
}

// ===== MAP INIT =====
function initMainMap() {
  if (mainMap) return;
  mainMap = L.map('mainMap').setView([-6.2088, 106.8456], 10);
  L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
    attribution: '© OpenStreetMap contributors',
    maxZoom: 18
  }).addTo(mainMap);
  renderMapMarkers(getFiltered());
}

function renderMapMarkers(listings) {
  mapMarkers.forEach(m => m.remove());
  mapMarkers = [];
  if (!mainMap) return;

  listings.forEach(l => {
    if (!l.lat || !l.lng) return;
    const color = MARKER_COLORS[l.type] || '#666';
    const marker = L.marker([l.lat, l.lng], { icon: createMarkerIcon(color) })
      .addTo(mainMap)
      .bindPopup(`
        <div style="min-width:180px;">
          <strong style="font-size:13px;">${escapeHtml(l.title)}</strong><br>
          <span style="color:#CE1126;font-weight:700;">${escapeHtml(l.price || '가격 문의')}</span><br>
          <span style="font-size:12px;color:#666;">📍 ${escapeHtml(l.locationKo || l.location)}</span><br>
          <button onclick="openModal('${String(l.id).replace(/[^\w-]/g, '')}')" style="
            margin-top:8px;padding:5px 12px;background:#CE1126;
            color:#fff;border:none;border-radius:6px;cursor:pointer;font-size:12px;
          ">상세보기</button>
        </div>
      `);
    marker.listingId = l.id;
    mapMarkers.push(marker);
  });
}

function flyToListing(listing) {
  if (!mainMap || !listing.lat) return;
  openMapPanel();
  mainMap.flyTo([listing.lat, listing.lng], 14, { duration: 1 });
  const marker = mapMarkers.find(m => m.listingId === listing.id);
  if (marker) marker.openPopup();
}

function openMapPanel() {
  if (!state.mapOpen) {
    $('mapPanel').classList.add('open');
    state.mapOpen = true;
    $('mapToggleBtn').textContent = '🗺️ 지도 닫기';
    setTimeout(() => mainMap && mainMap.invalidateSize(), 100);
  }
}

// ===== EVENTS =====
// 필터가 바뀌면 목록을 처음(첫 페이지)부터 다시 보여 준다.
function applyFilters() {
  state.visible = PAGE_SIZE;
  render();
}

// 검색 버튼·Enter 는 입력 지연(debounce)을 기다리지 않고 지금 입력값으로 바로 찾는다.
function searchNow() {
  state.filter.keyword = searchInput.value.trim();
  applyFilters();
  const header = document.querySelector('.content-header');
  if (header && header.getBoundingClientRect().top > window.innerHeight * 0.6) {
    header.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
}

function bindEvents() {
  searchInput.addEventListener('input', debounce(() => {
    state.filter.keyword = searchInput.value.trim();
    applyFilters();
  }, 250));

  searchInput.addEventListener('keydown', e => {
    if (e.key === 'Enter' && !e.isComposing) {
      e.preventDefault();
      searchNow();
    }
  });

  locationSelect.addEventListener('change', () => {
    state.filter.location = locationSelect.value;
    $('sidebarLocation').value = locationSelect.value;
    applyFilters();
  });

  $('sidebarLocation').addEventListener('change', () => {
    state.filter.location = $('sidebarLocation').value;
    locationSelect.value = $('sidebarLocation').value;
    applyFilters();
  });

  businessTypeSelect.addEventListener('change', () => {
    state.filter.businessType = businessTypeSelect.value;
    applyFilters();
  });

  sortSelect.addEventListener('change', () => {
    state.sort = sortSelect.value;
    applyFilters();
  });

  $('searchBtn').addEventListener('click', searchNow);

  document.querySelectorAll('.cat-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.cat-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      state.filter.category = btn.dataset.cat;
      applyFilters();
    });
  });

  $('koreanOnlyToggle').addEventListener('change', e => {
    state.filter.koreanOnly = e.target.checked;
    applyFilters();
  });

  $('resetBtn').addEventListener('click', resetFilters);

  $('priceRange').addEventListener('input', e => {
    state.filter.maxPrice = parseInt(e.target.value, 10);
    $('priceDisplay').textContent = formatPriceLabel(state.filter.maxPrice);
    applyFilters();
  });

  // 결과 목록 안의 버튼(상세보기·지도·더 보기·초기화)은 매번 다시 그려지므로 위임으로 받는다.
  listingsGrid.addEventListener('click', e => {
    const btn = e.target.closest('button');
    if (!btn) return;
    if (btn.classList.contains('btn-detail') && btn.dataset.id) {
      openModal(btn.dataset.id);
    } else if (btn.classList.contains('btn-map')) {
      const listing = state.listings.find(l => String(l.id) === btn.dataset.id);
      if (listing) flyToListing(listing);
    } else if (btn.id === 'loadMoreBtn') {
      state.visible += PAGE_SIZE;
      render();
    } else if (btn.id === 'emptyResetBtn') {
      resetFilters();
    }
  });

  modalOverlay.addEventListener('click', e => {
    if (e.target === modalOverlay) closeModal();
  });

  $('modalClose').addEventListener('click', closeModal);

  document.addEventListener('keydown', e => {
    if (e.key === 'Escape') closeModal();
  });

  $('mapToggleBtn').addEventListener('click', () => {
    const panel = $('mapPanel');
    state.mapOpen = !state.mapOpen;
    panel.classList.toggle('open', state.mapOpen);
    $('mapToggleBtn').textContent = state.mapOpen ? '🗺️ 지도 닫기' : '🗺️ 지도 보기';
    if (state.mapOpen && !mainMap) {
      initMainMap();
    } else if (state.mapOpen && mainMap) {
      setTimeout(() => mainMap.invalidateSize(), 100);
    }
  });

  $('mapPanelClose').addEventListener('click', () => {
    $('mapPanel').classList.remove('open');
    state.mapOpen = false;
    $('mapToggleBtn').textContent = '🗺️ 지도 보기';
  });

  // 모달 탭
  document.querySelectorAll('.modal-tab').forEach(tab => {
    tab.addEventListener('click', () => {
      document.querySelectorAll('.modal-tab').forEach(t => t.classList.remove('active'));
      document.querySelectorAll('.tab-content').forEach(c => c.classList.remove('active'));
      tab.classList.add('active');
      $('tab-' + tab.dataset.tab).classList.add('active');
      if (tab.dataset.tab === 'location' && modalMapInstance) {
        setTimeout(() => modalMapInstance.invalidateSize(), 100);
      }
    });
  });
}

// ===== FILTER & SORT =====
function getFiltered() {
  let results = [...state.listings];
  const { keyword, location, category, businessType, maxPrice, koreanOnly } = state.filter;

  // 한인 인수 가능 매물만: 스크래퍼가 붙인 koreanEligible 판정을 그대로 쓴다.
  // 판정 필드가 없는 구(舊) 매물(수동 등록분)은 '판정 없음'이므로 숨긴다.
  // 판정되지 않은 것을 가능으로 보여주면 필터의 의미가 없어진다.
  if (koreanOnly) {
    results = results.filter(l => l.koreanEligible === true);
  }

  if (keyword) {
    const tokens = S.tokenize(keyword);
    results = results.filter(l => S.matchesKeyword(l, tokens));
  }

  if (location !== ALL_REGIONS) {
    results = results.filter(l => S.regionMatches(location, S.regionKey(l)));
  }

  if (category !== 'all') {
    if (category === 'c2c') {
      results = results.filter(l => l.c2c);
    } else {
      results = results.filter(l => l.type === category);
    }
  }

  if (businessType !== ALL_TYPES) {
    results = results.filter(l => S.categoryKey(l) === businessType);
  }

  // 색인형 매물(커뮤니티)은 가격이 없다. null 을 0으로 취급하면 가격 필터를 항상
  // 통과하고 오름차순 최상단을 차지하므로, 가격 미표기는 필터에서 제외하지 않고
  // 정렬에서만 뒤로 보낸다.
  // 슬라이더 최댓값(기본 위치)은 화면에 '전체'로 표시되므로 상한 없이 본다.
  // 예전에는 Rp 250억 초과 매물이 조용히 빠져, 투자 요건(Rp 100억)을 충족하는
  // 대형 공장 매물처럼 오히려 외국인 인수가 현실적인 물건이 목록에서 사라졌다.
  if (maxPrice < PRICE_RANGE_MAX) {
    results = results.filter(l => l.priceNum == null || l.priceNum <= maxPrice);
  }

  const priceAsc = l => (l.priceNum == null ? Infinity : l.priceNum);
  const priceDesc = l => (l.priceNum == null ? -Infinity : l.priceNum);
  if (state.sort === 'price-asc') results.sort((a, b) => priceAsc(a) - priceAsc(b));
  else if (state.sort === 'price-desc') results.sort((a, b) => priceDesc(b) - priceDesc(a));
  else if (state.sort === 'revenue') {
    results.sort((a, b) => (b.monthlyRevenueNum || 0) - (a.monthlyRevenueNum || 0));
  } else {
    // 최신순: 게시일을 아는 매물을 게시일 순으로, 모르는 매물은 그 뒤에 둔다(MnaSearch.compareLatest).
    // 예전에는 숫자 id 로 정렬해 데모 매물이 맨 위, 'live-…' 같은 실제 수집 매물은 전부 뒤였다.
    const updatedAt = l => (SOURCE_INFO[S.sourcePrefix(l)] || {}).updatedAt;
    results.sort((a, b) => S.compareLatest(a, b, updatedAt));
  }

  return results;
}

// ===== RENDER =====
function render() {
  const filtered = getFiltered();
  const hasc2c = filtered.some(l => l.c2c) && (state.filter.category === 'all' || state.filter.category === 'c2c');
  const kw = state.filter.keyword;

  c2cWarning.classList.toggle('hidden', !hasc2c);
  resultCount.innerHTML = (kw ? `‘${escapeHtml(kw)}’ ` : '') + `총 <strong>${filtered.length}</strong>개 매물`;

  if (filtered.length === 0) {
    listingsGrid.innerHTML = `
      <div class="empty-state">
        <div class="icon">🔍</div>
        <p>검색 조건에 맞는 매물이 없습니다.<br>
        다른 표현(예: 카페 ↔ cafe, 세탁 ↔ laundry)으로 찾거나 지역·업종 필터를 풀어 보세요.</p>
        <button class="btn-reset" id="emptyResetBtn" style="max-width:200px;margin:16px auto 0;">필터 초기화</button>
      </div>`;
    renderMapMarkers([]);
    scheduleUrlWrite();
    return;
  }

  const shown = filtered.slice(0, state.visible);
  const rest = filtered.length - shown.length;
  listingsGrid.innerHTML = shown.map(renderCard).join('')
    + (rest > 0
      ? `<div class="load-more-wrap"><button class="btn-load-more" id="loadMoreBtn">더 보기 (${rest}개 남음)</button></div>`
      : '');

  renderMapMarkers(filtered);
  scheduleUrlWrite();
}

// 원문 링크는 수집기가 https 로 만들지만, javascript: 같은 주소가 섞여도 링크로 쓰지 않는다.
function safeUrl(u) {
  return /^https?:\/\//i.test(String(u || '')) ? String(u) : '';
}

function escapeHtml(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

// 외국인(한국인) 취득 판정 배지. 스크래퍼(enrich.py)가 붙인 값이 없으면 아무것도 표시하지 않는다.
const FOREIGN_TAGS = {
  '가능': { icon: '🟢', cls: 'foreign-ok' },
  '조건부': { icon: '🟡', cls: 'foreign-cond' },
  '불가': { icon: '🔴', cls: 'foreign-no' }
};

function foreignBadge(l) {
  const tag = FOREIGN_TAGS[l.foreignStatus];
  if (!tag) return '';
  const opLabel = l.operability && l.operability !== '운영가능'
    ? ` · 운영 ${escapeHtml(l.operability)}` : '';
  return `<div class="foreign-tag ${tag.cls}" title="${escapeHtml(l.foreignReason || '')}">`
    + `${tag.icon} 외국인 취득 ${escapeHtml(l.foreignStatus)}${opLabel}</div>`;
}

function postedLabel(l) {
  if (!l.postedAt) return '';
  const day = String(l.postedAt).slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(day) ? ` · 게시 ${day}` : '';
}

function renderCard(l) {
  const badgeClass = l.c2c ? 'badge-c2c' : {
    akuisisi: 'badge-akuisisi',
    investor: 'badge-investor',
    jual: 'badge-jual',
    sewa: 'badge-sewa'
  }[l.subtype] || '';

  const stats = [];
  if (l.monthlyRevenue) stats.push(`<span class="stat-pill pill-revenue">월매출 ${escapeHtml(l.monthlyRevenue)}</span>`);
  if (l.profit) stats.push(`<span class="stat-pill pill-profit">이익률 ${escapeHtml(l.profit)}</span>`);
  if (l.area) stats.push(`<span class="stat-pill pill-area">${escapeHtml(l.area)}m²</span>`);
  if (l.floors) stats.push(`<span class="stat-pill pill-floor">${escapeHtml(l.floors)}층</span>`);

  const locationLabel = l.locationKo || l.location;
  const foreignTag = foreignBadge(l);
  const id = escapeHtml(l.id);
  const source = SOURCE_INFO[S.sourcePrefix(l)];
  const sourceUrl = safeUrl(l.sourceUrl);

  return `
    <div class="card">
      <div class="card-emoji">
        ${escapeHtml(l.images || '🏷️')}
        <span class="card-badge ${badgeClass}">${escapeHtml(l.badge)}</span>
        ${l.c2c ? '<span class="card-c2c-tag">직거래</span>' : ''}
      </div>
      <div class="card-body">
        <div class="card-category">${escapeHtml(l.category)}</div>
        <div class="card-title">${escapeHtml(l.title)}</div>
        <div class="card-location">📍 ${escapeHtml(locationLabel)}</div>
        ${source ? `<div class="card-source">${escapeHtml(source.name)}${escapeHtml(postedLabel(l))}</div>` : ''}
        ${foreignTag}
        <div class="card-stats">${stats.join('') || '<span class="stat-pill pill-area">상세정보 보기</span>'}</div>
        <div class="card-price">${escapeHtml(l.price || '가격 문의 · 원문 확인')}</div>
        <div class="card-footer">
          <button class="btn-detail" data-id="${id}">상세보기</button>
          ${l.lat ? `<button class="btn-map" data-id="${id}" title="지도에서 보기" style="padding:9px 10px;border:1.5px solid var(--blue);border-radius:8px;background:#fff;color:var(--blue);cursor:pointer;font-size:14px;">🗺️</button>` : ''}
          ${sourceUrl ? `<a class="btn-detail" style="text-decoration:none;text-align:center;" href="${escapeHtml(sourceUrl)}" target="_blank" rel="noopener">원문 ↗</a>` : ''}
          ${!l.whatsapp ? '' : `<a class="btn-wa" href="https://wa.me/${escapeHtml(String(l.whatsapp).replace(/[^\d]/g, ''))}" target="_blank" rel="noopener">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413z"/></svg>
            문의
          </a>`}
        </div>
      </div>
    </div>`;
}

// ===== MODAL: 한글 요약 & 인수 스크리닝 =====
// 두 블록 모두 scraper/enrich.py 가 붙인 필드에만 의존한다.
// 판정이 없는 매물(수동 등록분)에서는 영역 자체를 숨긴다 — 빈 제목만 남으면
// 판정을 했는데 결과가 없는 것처럼 읽히기 때문이다.
function renderSummaryKo(l) {
  const box = $('modalSummaryKo');
  if (!box) return;
  const lines = l.summaryKo || [];
  if (!lines.length) {
    box.style.display = 'none';
    box.innerHTML = '';
    return;
  }
  box.style.display = 'block';
  box.innerHTML = '<h4>한글 요약 <span class="note">원문에서 뽑은 항목만 · 기계 번역 아님</span></h4>'
    + '<ul>' + lines.map(t => `<li>${escapeHtml(t)}</li>`).join('') + '</ul>';
}

function renderScreening(l) {
  const box = $('foreignScreening');
  if (!box) return;
  if (!l.foreignStatus) {
    box.style.display = 'none';
    box.innerHTML = '';
    return;
  }

  const tag = FOREIGN_TAGS[l.foreignStatus] || { icon: '⚪', cls: '' };
  const blocks = [
    `<div class="screening-verdict ${tag.cls}">${tag.icon} 외국인 취득 ${escapeHtml(l.foreignStatus)}`
    + `<span class="note">${escapeHtml(l.foreignReason || '')}</span></div>`
  ];

  if (l.operability) {
    blocks.push(`<div class="screening-verdict">🏪 운영 실체 ${escapeHtml(l.operability)}`
      + `<span class="note">${escapeHtml((l.operabilityReasons || []).join(' · '))}</span></div>`);
  }

  const list = (title, items) => (items && items.length)
    ? `<h4>${title}</h4><ul>${items.map(t => `<li>${escapeHtml(t)}</li>`).join('')}</ul>`
    : '';
  blocks.push(list('필요한 절차', l.foreignSteps));
  blocks.push(list('계약 전 확인 항목', l.operabilityTodos));
  blocks.push('<p class="note">공개 데이터 기반 1차 스크리닝입니다. '
    + '계약 전 공증인(notaris)·BKPM 확인이 필요합니다.</p>');

  box.style.display = 'block';
  box.innerHTML = blocks.join('');
}

// ===== MODAL =====
function openModal(id) {
  const l = state.listings.find(x => String(x.id) === String(id));
  if (!l) return;

  // 기본정보 탭 초기화
  document.querySelectorAll('.modal-tab').forEach(t => t.classList.remove('active'));
  document.querySelectorAll('.tab-content').forEach(c => c.classList.remove('active'));
  document.querySelector('.modal-tab[data-tab="info"]').classList.add('active');
  $('tab-info').classList.add('active');

  $('modalTitle').textContent = l.title;
  $('modalLocation').textContent = '📍 ' + (l.locationKo || l.location) + ' · ' + l.category;
  $('modalEmoji').textContent = l.images;
  $('modalPrice').textContent = l.price || '가격 문의 · 원문 확인';
  // 색인형 매물(커뮤니티)은 본문을 저장하지 않으므로 원문으로 안내한다.
  $('modalDesc').textContent = l.description
    || (l.indexOnly ? '이 매물은 원문 링크에서 상세 내용을 확인하세요.' : '');

  const infoStats = [
    l.area ? { label: '면적', value: l.area + 'm²' } : null,
    l.floors ? { label: '층수', value: l.floors + '층' } : null,
    l.established ? { label: '설립연도', value: l.established + '년' } : null,
    { label: '위치', value: l.locationKo || l.location },
    { label: '거래유형', value: l.badge }
  ].filter(Boolean);

  $('modalStats').innerHTML = infoStats.map(s => `
    <div class="modal-stat">
      <div class="label">${s.label}</div>
      <div class="value">${escapeHtml(s.value)}</div>
    </div>`).join('');

  const financeStats = [
    l.monthlyRevenue ? { label: '월 매출', value: l.monthlyRevenue } : null,
    l.profit ? { label: '이익률', value: l.profit } : null,
    l.price ? { label: '인수가', value: l.price } : null
  ].filter(Boolean);

  $('modalFinanceStats').innerHTML = financeStats.length
    ? financeStats.map(s => `
      <div class="modal-stat">
        <div class="label">${s.label}</div>
        <div class="value">${escapeHtml(s.value)}</div>
      </div>`).join('')
    : '<p style="color:var(--gray-400);padding:20px;text-align:center;">재무 정보 없음 (부동산 매물)</p>';

  $('modalFacilities').innerHTML = (l.facilities || []).map(f =>
    `<span class="facility-tag">✓ ${escapeHtml(f)}</span>`).join('');

  const waBtn = $('modalWaBtn');
  if (l.whatsapp) {
    waBtn.style.display = '';
    waBtn.href = `https://wa.me/${String(l.whatsapp).replace(/[^\d]/g, '')}`;
  } else if (safeUrl(l.sourceUrl)) {
    waBtn.style.display = '';
    waBtn.href = safeUrl(l.sourceUrl);
    waBtn.target = '_blank';
  } else {
    waBtn.style.display = 'none';
  }

  const foreignWarning = $('foreignWarning');
  if (l.foreignNote) {
    foreignWarning.textContent = '🌏 외국인 안내: ' + l.foreignNote;
    foreignWarning.style.display = 'block';
  } else if (l.type === 'properti') {
    foreignWarning.textContent = '🌏 외국인 주의: 인도네시아 부동산 직접 소유 제한. PT PMA 법인 또는 Leasehold 방식 필요. 공증인(Notaris) 공증 필수.';
    foreignWarning.style.display = 'block';
  } else {
    foreignWarning.style.display = 'none';
  }

  renderSummaryKo(l);
  renderScreening(l);

  $('modalLocationText').textContent = `📍 ${l.locationKo || l.location}${l.lat ? ` (${l.lat}, ${l.lng})` : ''}`;

  // 모달 미니맵
  if (l.lat && l.lng) {
    setTimeout(() => initModalMap(l), 150);
  } else {
    $('modalMap').innerHTML = '<p style="text-align:center;padding:40px;color:#9ca3af;">좌표 정보 없음</p>';
  }

  modalOverlay.classList.add('open');
  document.body.style.overflow = 'hidden';
}

function initModalMap(listing) {
  if (modalMapInstance) {
    modalMapInstance.remove();
    modalMapInstance = null;
  }
  modalMapInstance = L.map('modalMap').setView([listing.lat, listing.lng], 15);
  L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
    attribution: '© OpenStreetMap contributors',
    maxZoom: 18
  }).addTo(modalMapInstance);
  const color = MARKER_COLORS[listing.type] || '#666';
  L.marker([listing.lat, listing.lng], { icon: createMarkerIcon(color) })
    .addTo(modalMapInstance)
    .bindPopup(escapeHtml(listing.locationKo || listing.location))
    .openPopup();
}

function closeModal() {
  modalOverlay.classList.remove('open');
  document.body.style.overflow = '';
  if (modalMapInstance) {
    modalMapInstance.remove();
    modalMapInstance = null;
  }
}

// ===== UTILITIES =====
function resetFilters() {
  state.filter = {
    keyword: '',
    location: ALL_REGIONS,
    category: 'all',
    businessType: ALL_TYPES,
    maxPrice: PRICE_RANGE_MAX,
    koreanOnly: false
  };
  syncControls();
  applyFilters();
}

function formatPriceLabel(val) {
  if (val >= PRICE_RANGE_MAX) return '전체';
  if (val >= 1000000000) return `Rp ${(val / 1000000000).toFixed(1)}M 이하`;
  if (val >= 1000000) return `Rp ${(val / 1000000).toFixed(0)}jt 이하`;
  return '전체';
}

function debounce(fn, delay) {
  let timer;
  return (...args) => {
    clearTimeout(timer);
    timer = setTimeout(() => fn(...args), delay);
  };
}

function updateCatCounts() {
  const counts = { all: state.listings.length, bisnis: 0, ruko: 0, properti: 0, c2c: 0 };
  state.listings.forEach(l => {
    if (l.type === 'bisnis') counts.bisnis++;
    else if (l.type === 'ruko') counts.ruko++;
    else if (l.type === 'properti') counts.properti++;
    if (l.c2c) counts.c2c++;
  });
  document.querySelectorAll('.cat-btn').forEach(btn => {
    const c = counts[btn.dataset.cat] || 0;
    const span = btn.querySelector('.count');
    if (span) span.textContent = c;
  });
}

document.addEventListener('DOMContentLoaded', init);
