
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
const CACHE_TIME = 30 * 60 * 1000;
const MAX_CACHE_SIZE = 200;

const searchCache = new Map();
const pendingRequests = new Map();

function normalizeQuery(name) {
  return name.trim().replace(/\s+/g, ' ').toLowerCase();
}

function getItems(data) {
  const body = data?.body;
  const items = body?.items?.item ?? body?.items;

  if (!items) return [];

  return Array.isArray(items) ? items : [items];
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
  searchCache.delete(key);

  while (searchCache.size >= MAX_CACHE_SIZE) {
    const oldestKey = searchCache.keys().next().value;

    if (oldestKey === undefined) break;

    searchCache.delete(oldestKey);
  }

  searchCache.set(key, {
    data,
    expiresAt: Date.now() + CACHE_TIME,
  });
}

// 공통 검색 함수
async function getFoodSearchResult(name) {
  const cacheKey = normalizeQuery(name);

  // 캐시 확인
  const cached = searchCache.get(cacheKey);

  if (cached && cached.expiresAt > Date.now()) {
    searchCache.delete(cacheKey);
    searchCache.set(cacheKey, cached);

    return {
      ...cached.data,
      cached: true,
    };
  }

  if (cached) {
    searchCache.delete(cacheKey);
  }

  // 동일 검색어의 중복 요청 방지
  let request = pendingRequests.get(cacheKey);

  if (!request) {
    const params = new URLSearchParams({
      serviceKey: process.env.FOOD_API_KEY,
      pageNo: '1',
      numOfRows: '30',
      type: 'json',
      FOOD_NM_KR: name,
    });

    request = searchAPI(params)
      .then(({ totalCount, items }) => {
        const result = {
          success: true,
          totalCount,
          items,
        };

        saveCache(cacheKey, result);

        return result;
      })
      .finally(() => {
        pendingRequests.delete(cacheKey);
      });

    pendingRequests.set(cacheKey, request);
  }

  const result = await request;

  return {
    ...result,
    cached: false,
  };
}

// 서버 상태 확인 및 Render 깨우기
app.get('/api/health', (req, res) => {
  res.json({
    success: true,
    message: 'MealMate 서버가 정상적으로 실행 중입니다.',
  });
});

// 음식 검색
app.get('/api/foods', async (req, res) => {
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

    const result = await getFoodSearchResult(name);

    if (!res.headersSent) {
      res.json(result);
    }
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
