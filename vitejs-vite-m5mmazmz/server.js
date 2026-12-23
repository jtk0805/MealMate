import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const app = express();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const distPath = path.join(__dirname, 'dist');

app.use(cors());
app.use(express.json());

const API_URL =
  'https://apis.data.go.kr/1471000/FoodNtrCpntDbInfo03/getFoodNtrCpntDbInq03';

// 캐시 설정
const CACHE_TIME = 24 * 60 * 60 * 1000; // 24시간 (영양정보는 자주 바뀌지 않음)
const EMPTY_CACHE_TIME = 30 * 60 * 1000; // 결과 없음은 30분
const MAX_CACHE_SIZE = 500;

// 화면에서 실제로 사용하는 항목만 전달
const FOOD_FIELDS = [
  'FOOD_CD', 'FOOD_NM_KR', 'SERVING_SIZE',
  'AMT_NUM1', 'AMT_NUM3', 'AMT_NUM4', 'AMT_NUM6',
];

function pickFields(item) {
  return Object.fromEntries(FOOD_FIELDS.map((key) => [key, item?.[key]]));
}

const searchCache = new Map();
const pendingRequests = new Map();

// 검색어 정리
function normalizeQuery(name) {
  return name.trim().replace(/\s+/g, ' ').toLowerCase();
}

// 음식 목록 추출
function getItems(data) {
  const body = data?.body;
  const items = body?.items?.item ?? body?.items;

  if (!items) return [];

  return (Array.isArray(items) ? items : [items]).map(pickFields);
}

// 식약처 API 요청
async function searchAPI(params) {
  const url = `${API_URL}?${params.toString()}`;

  const response = await fetch(url, {
    signal: AbortSignal.timeout(15000),
  });

  if (!response.ok) {
    throw new Error(`API HTTP 오류: ${response.status}`);
  }

  const text = await response.text();

  let data;

  try {
    data = JSON.parse(text);
  } catch {
    throw new Error('API 응답을 JSON으로 변환하지 못했습니다.');
  }

  if (data?.header?.resultCode !== '00') {
    throw new Error(
      `식약처 API 오류: ${data?.header?.resultMsg || '알 수 없는 오류'}`
    );
  }

  return {
    totalCount: Number(data?.body?.totalCount ?? 0),
    items: getItems(data),
  };
}

// 캐시 저장
function saveCache(key, data) {
  // 기존 항목 삭제 후 다시 추가해 최근 사용 순서 유지
  searchCache.delete(key);

  while (searchCache.size >= MAX_CACHE_SIZE) {
    const oldestKey = searchCache.keys().next().value;

    if (oldestKey === undefined) break;

    searchCache.delete(oldestKey);
  }

  searchCache.set(key, {
    data,
    expiresAt:
      Date.now() + (data.items.length ? CACHE_TIME : EMPTY_CACHE_TIME),
  });
}

// 식약처 조회 (같은 검색어의 동시 요청은 하나로 합침)
function loadFoods(cacheKey, name) {
  let request = pendingRequests.get(cacheKey);

  if (request) return request;

  const params = new URLSearchParams({
    serviceKey: process.env.FOOD_API_KEY,
    pageNo: '1',
    numOfRows: '30',
    type: 'json',
    FOOD_NM_KR: name,
  });

  const startedAt = Date.now();

  request = searchAPI(params)
    .then(({ totalCount, items }) => {
      const result = { success: true, totalCount, items };

      // 검색 결과가 없어도 캐시
      saveCache(cacheKey, result);

      return result;
    })
    .finally(() => {
      console.log(`식약처 응답 "${cacheKey}": ${Date.now() - startedAt}ms`);
      pendingRequests.delete(cacheKey);
    });

  pendingRequests.set(cacheKey, request);

  return request;
}

// 음식 검색
app.get('/api/foods', async (req, res) => {
  const startedAt = Date.now();

  // 브라우저 개발자 도구에서 처리 시간을 확인할 수 있도록 표시
  const send = (result, source) => {
    res.set('Server-Timing', `${source};dur=${Date.now() - startedAt}`);
    res.json({ ...result, cached: source !== 'mfds' });
  };

  try {
    const name = String(req.query.name || '').trim();

    if (!name) {
      return res.status(400).json({
        success: false,
        message: '음식 이름을 입력해 주세요.',
      });
    }

    if (!process.env.FOOD_API_KEY) {
      throw new Error('FOOD_API_KEY 환경변수를 확인해 주세요.');
    }

    const cacheKey = normalizeQuery(name);
    const cached = searchCache.get(cacheKey);

    if (cached) {
      // 최근 사용 순서 갱신
      searchCache.delete(cacheKey);
      searchCache.set(cacheKey, cached);

      if (cached.expiresAt > Date.now()) {
        return send(cached.data, 'cache');
      }

      // 만료된 결과는 먼저 보여 주고, 뒤에서 새로 받아 옴
      loadFoods(cacheKey, name).catch((error) => {
        console.error('캐시 갱신 오류:', error.message);
      });

      return send(cached.data, 'stale');
    }

    send(await loadFoods(cacheKey, name), 'mfds');
  } catch (error) {
    console.error('음식 검색 오류:', error.message);

    if (!res.headersSent) {
      res.status(500).json({
        success: false,
        message: error.message || '음식 검색에 실패했습니다.',
      });
    }
  }
});

// 빌드된 React 화면 제공
app.use(express.static(distPath));

// React 페이지 경로
app.use((req, res, next) => {
  if (req.method !== 'GET' || req.path.startsWith('/api/')) {
    return next();
  }

  res.sendFile(path.join(distPath, 'index.html'), (error) => {
    if (error) next(error);
  });
});

// Render 서버 실행
const PORT = process.env.PORT || 3001;

app.listen(PORT, '0.0.0.0', () => {
  console.log(`MealMate 서버 실행 중: ${PORT}`);
});
