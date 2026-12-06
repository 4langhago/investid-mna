// 매물 공통 정의.
//
// 2026-12-06: 사이트 첫 배포 때 넣었던 데모 매물 105건(연번 가짜 WhatsApp 번호, 원문 링크 없음)을
// 지웠다. 실제 수집 매물과 섞여 검색 결과를 오염시켰고, '최신순'(숫자 id 우선)에서 맨 위를
// 차지했으며, 가짜 번호가 실제 타인의 번호일 수 있었다. 실제 매물은 js/*_data.js(스크래퍼
// 산출물)에서 오고, 관리자가 admin.html 로 등록한 매물은 db.js 가 localStorage 로 보존한다.
const LISTINGS = [];

const CATEGORIES = {
  bisnis: "비즈니스 M&A",
  ruko: "루코 & 상업용 부동산",
  properti: "부동산 매매",
  c2c: "직거래 (C2C)"
};

const LOCATIONS = [
  "전체 지역",
  "Jakarta Utara",
  "Jakarta Selatan",
  "Jakarta Barat",
  "Jakarta Timur",
  "Jakarta Pusat",
  "Gading Serpong",
  "BSD",
  "Depok",
  "Tangerang",
  "Bekasi",
  "Bali",
  "Surabaya",
  "Bandung",
  "Semarang"
];

const LOCATION_KO = {
  "전체 지역": "전체 지역",
  "Jakarta Utara": "자카르타 북부",
  "Jakarta Selatan": "자카르타 남부",
  "Jakarta Barat": "자카르타 서부",
  "Jakarta Timur": "자카르타 동부",
  "Jakarta Pusat": "자카르타 중부",
  "Gading Serpong": "가딩 세르퐁",
  "BSD": "BSD",
  "Depok": "데포",
  "Tangerang": "탕그랑",
  "Bekasi": "브카시",
  "Bali": "발리",
  "Surabaya": "수라바야",
  "Bandung": "반둥",
  "Semarang": "스마랑",
  // 수집 매물에서 나오는 지역(시·군 접미어 Kota/Kab. 를 뗀 이름). 없는 지역은 원문 표기 그대로 보인다.
  "Jakarta": "자카르타",
  "Tangerang Selatan": "탕그랑 남부",
  "Bogor": "보고르",
  "Karawang": "까라왕",
  "Cikarang": "찌까랑",
  "Cibitung": "찌비뚱",
  "Kelapa Gading": "끌라빠 가딩",
  "Bandung Barat": "반둥 바랏",
  "Cimahi": "찌마히",
  "Sukabumi": "수까부미",
  "Sumedang": "수메당",
  "Malang": "말랑",
  "Sidoarjo": "시도아르조",
  "Pasuruan": "빠수루안",
  "Yogyakarta": "족자카르타",
  "Salatiga": "살라띠가",
  "Boyolali": "보욜랄리",
  "Karanganyar": "까랑아냐르",
  "Nganjuk": "응안죽",
  "Pemalang": "쁘말랑",
  "Lebak": "르박",
  "Medan": "메단",
  "Batam": "바탐",
  "Asahan": "아사한",
  "Labuhanbatu": "라부한바뚜",
  "Pontianak": "뽄띠아낙",
  "Manado": "마나도",
  "Badung": "바둥(발리)",
  "Serang": "세랑",
  "Indonesia": "지역 미상"
};

const BUSINESS_TYPES = [
  "전체 업종",
  "카페 & 레스토랑",
  "프랜차이즈",
  "제조업",
  "주차장",
  "뷰티 & 클리닉",
  "편의점 & 소매",
  "피트니스",
  "루코",
  "토지",
  "사무실 빌딩",
  "빌라 & 부동산",
  "세탁소",
  "교육 학원",
  "IT & 스타트업",
  "물류 창고",
  "숙박업",
  "자동차 서비스"
];
