"""사이트 검색 규칙(js/search.js)을 실제 수집 데이터(js/*_data.js)로 시험한다.

2026-12-06 에 확인한 결함의 회귀 시험이다.
- 지역·업종 드롭다운이 데모 매물용 고정 목록과 완전 일치로 비교해 수집 매물 대부분을 못 골랐다.
- 'cafe jakarta' 처럼 두 단어 검색은 항상 0건이었다.
- 연번 가짜 WhatsApp 번호의 데모 매물 105건이 실제 매물과 섞여 최신순 맨 위에 나왔다.

브라우저 코드라 node 로 실행한다. node 가 없는 환경에서는 이 파일만 건너뛴다.
"""
import json
import pathlib
import shutil
import subprocess

import pytest

ROOT = pathlib.Path(__file__).resolve().parents[2]
NODE = shutil.which("node")

HARNESS = r"""
const fs = require('fs'), vm = require('vm'), path = require('path');
const root = process.argv[1];
const ctx = { console, localStorage: { getItem() { return null; }, setItem() {} }, window: {} };
ctx.globalThis = ctx;
vm.createContext(ctx);
const load = f => vm.runInContext(
  fs.readFileSync(path.join(root, 'js', f), 'utf8').replace(/^(const|let) /gm, 'var '), ctx, { filename: f });
['data.js', 'live_data.js', 'business_data.js', 'olx_data.js', 'community_data.js',
 'smergers_data.js', 'db.js', 'search.js'].forEach(load);
const S = ctx.window.MnaSearch;
const L = ctx.LISTINGS;
const out = {};

out.total = L.length;
out.sampleIds = L.filter(l => typeof l.id === 'number' && l.id <= 1000).length;

out.regionKeys = Object.fromEntries([
  'Bekasi Kota', 'Bogor Kab.', 'Kab. Badung', 'Sidoarjo  Kab.', 'Special Capital Region of Jakarta',
  'Jakarta Selatan', 'Tangerang Selatan Kota', 'South Jakarta', 'West Jakarta'
].map(loc => [loc, S.regionKey({ location: loc })]));
out.regionKeyKo = S.regionKey({ location: 'Indonesia', locationKo: '찌까랑' });
out.regionKeyUnknown = S.regionKey({ location: 'Indonesia', locationKo: '지역 미상' });
// 첫 단어가 같아도 방위 이름이 아니면 묶지 않는다(서로 먼 지역)
out.parents = ['Jakarta Selatan', 'Bandung Barat', 'Tanjung Pinang', 'Kelapa Gading', 'Gading Serpong']
  .map(k => S.parentRegion(k));
out.tanjungGrouped = S.regionMatches('Tanjung', 'Tanjung Pinang');

// 모든 매물이 어떤 지역 항목으로든 걸리는지, 각 항목이 비어 있지 않은지
const regionOpts = S.buildRegionOptions(L);
out.regionUnreachable = L.filter(l => !regionOpts.some(o => S.regionMatches(o.value, S.regionKey(l)))).length;
out.regionEmpty = regionOpts.filter(o =>
  L.filter(l => S.regionMatches(o.value, S.regionKey(l))).length !== o.count).map(o => o.value);
out.regionValues = regionOpts.map(o => o.value);
out.jakartaAll = L.filter(l => S.regionMatches('Jakarta', S.regionKey(l))).length;
out.jakartaSelatan = L.filter(l => S.regionMatches('Jakarta Selatan', S.regionKey(l))).length;
out.bekasiAll = L.filter(l => S.regionMatches('Bekasi', S.regionKey(l))).length;
out.bekasiRaw = L.filter(l => /bekasi/i.test(l.location)).length;

const catOpts = S.buildCategoryOptions(L);
out.categoryUnreachable = L.filter(l => !catOpts.some(o => o.value === S.categoryKey(l))).length;
out.categorySum = catOpts.reduce((n, o) => n + o.count, 0);

const search = q => L.filter(l => S.matchesKeyword(l, q));
const titles = q => search(q).map(l => String(l.title).toLowerCase());
out.tokens = S.tokenize('  Cafe,  JAKARTA! ');
out.cafeJakarta = search('cafe jakarta').length;
out.cafeJakartaAllHaveBoth = search('cafe jakarta').every(l => {
  const h = JSON.stringify(l).toLowerCase();
  return /caf|kopi|coffee|warkop|카페|커피/.test(h) && /jakarta|자카르타|jkt/.test(h);
});
out.ko = { cafe: search('카페').length, laundryKo: search('세탁').length, laundryEn: search('laundry').length,
           restaurantKo: search('식당').length, factoryKo: search('공장').length, ruko: search('루코').length };
out.restoranTitles = titles('restoran').length;
out.nonsense = search('zzqqxx').length;
out.empty = search('   ').length;

// '토지 면적 120m²' 같은 면적 줄과 'luas tanah' 때문에 루코 대부분이 '토지'로 걸리던 문제
const ruko = L.filter(l => l.type === 'ruko').length;
out.land = { total: search('토지').length, ruko: search('토지').filter(l => l.type === 'ruko').length, rukoAll: ruko };
// '발리'가 'Baliwerti'(수라바야 지명)·'balik' 에 걸리지 않는다
out.baliNotBali = search('발리').filter(l => {
  const k = S.regionKey(l);
  return k !== 'Bali' && k !== 'Badung' && !/(^|[^a-z])bali([^a-z]|$)/i.test(JSON.stringify(l));
}).map(l => l.id);

// 최신순: 게시일 있는 매물이 먼저(게시일 내림차순), 없는 매물은 뒤
const upd = { 'live-': '2026-12-05T02:15:32Z', 'smg-': '2026-12-06T06:27:56Z' };
const sorted = [...L].sort((a, b) => S.compareLatest(a, b, l => upd[S.sourcePrefix(l)]));
const times = sorted.map(l => S.listingTime(l));
const firstUndated = times.findIndex(t => isNaN(t));
out.latest = {
  datedFirst: firstUndated === -1 || times.slice(firstUndated).every(t => isNaN(t)),
  descending: times.slice(0, firstUndated === -1 ? undefined : firstUndated)
    .every((t, i, a) => i === 0 || a[i - 1] >= t),
  // 게시일 없는 소스끼리는 더 최근에 수집된 소스가 먼저
  undatedOrder: firstUndated === -1 ? [] : [...new Set(sorted.slice(firstUndated).map(S.sourcePrefix))],
  page1Smergers: sorted.slice(0, 48).filter(l => S.sourcePrefix(l) === 'smg-').length
};
out.timePosted = S.listingTime({ postedAt: '2026-11-24T12:24:51' });
out.timeManual = S.listingTime({ id: 1733480000000 });
out.timeNone = S.listingTime({ id: 'live-1' });
out.prefix = [S.sourcePrefix({ id: 'olx-1' }), S.sourcePrefix({ id: 1733480000000 })];

process.stdout.write(JSON.stringify(out));
"""


@pytest.fixture(scope="module")
def result():
    if NODE is None:
        pytest.skip("node 가 없어 브라우저 검색 코드를 실행할 수 없다")
    proc = subprocess.run([NODE, "-e", HARNESS, str(ROOT)], capture_output=True,
                          text=True, encoding="utf-8", timeout=60)
    assert proc.returncode == 0, proc.stderr
    return json.loads(proc.stdout)


def test_demo_listings_are_gone(result):
    assert result["total"] > 0
    assert result["sampleIds"] == 0


def test_no_fake_demo_whatsapp_numbers_in_site_data():
    for path in (ROOT / "js").glob("*.js"):
        assert "+628123456" not in path.read_text(encoding="utf-8"), path.name


def test_region_keys_merge_source_spellings(result):
    assert result["regionKeys"] == {
        "Bekasi Kota": "Bekasi",
        "Bogor Kab.": "Bogor",
        "Kab. Badung": "Badung",
        "Sidoarjo  Kab.": "Sidoarjo",
        "Special Capital Region of Jakarta": "Jakarta",
        "Jakarta Selatan": "Jakarta Selatan",
        "Tangerang Selatan Kota": "Tangerang Selatan",
        "South Jakarta": "Jakarta Selatan",
        "West Jakarta": "Jakarta Barat",
    }
    assert result["regionKeyKo"] == "Cikarang"
    assert result["regionKeyUnknown"] == "Indonesia"


def test_every_listing_is_reachable_by_region_and_category(result):
    assert result["regionUnreachable"] == 0
    assert result["regionEmpty"] == []
    assert result["categoryUnreachable"] == 0
    assert result["categorySum"] == result["total"]


def test_parent_region_includes_sub_areas(result):
    assert "Jakarta" in result["regionValues"]
    assert result["jakartaAll"] > result["jakartaSelatan"] > 0
    # 'Bekasi Kota'·'Bekasi Kab.'·'Bekasi' 가 모두 '브카시' 하나로 잡힌다
    assert result["bekasiAll"] == result["bekasiRaw"] > 0
    assert result["regionValues"][-1] == "Indonesia"


def test_only_direction_names_are_grouped(result):
    assert result["parents"] == ["Jakarta", "Bandung", None, None, None]
    assert result["tanjungGrouped"] is False


def test_multi_word_keyword_is_and_match(result):
    assert result["tokens"] == ["cafe", "jakarta"]
    assert result["cafeJakarta"] > 0
    assert result["cafeJakartaAllHaveBoth"]


def test_korean_keywords_find_indonesian_listings(result):
    ko = result["ko"]
    assert ko["laundryKo"] >= ko["laundryEn"] > 0
    assert ko["restaurantKo"] >= result["restoranTitles"] > 0
    assert ko["cafe"] > 0 and ko["factoryKo"] > 0 and ko["ruko"] > 0


def test_keyword_edge_cases(result):
    assert result["nonsense"] == 0
    assert result["empty"] == result["total"]


def test_area_lines_and_place_names_do_not_pollute_search(result):
    land = result["land"]
    # 루코 148건 중 대부분이 면적 줄 때문에 '토지'로 걸리던 문제
    assert land["ruko"] <= land["rukoAll"] // 10
    assert result["baliNotBali"] == []


def test_latest_sort_puts_dated_listings_first(result):
    latest = result["latest"]
    assert latest["datedFirst"] and latest["descending"]
    # 게시일 없는 SMERGERS 가 수집 시각 덕에 1페이지를 독점하던 문제
    assert latest["page1Smergers"] == 0
    assert latest["undatedOrder"] == ["smg-", "live-"]


def test_listing_time(result):
    assert result["timePosted"] > 0
    assert result["timeManual"] == 1733480000000
    assert result["timeNone"] is None  # NaN 은 JSON 에서 null
    assert result["prefix"] == ["olx-", "manual"]
