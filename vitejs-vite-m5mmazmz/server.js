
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

// 캐싱 설정
const CACHE_TIME = 5 * 60 * 1000;
const MAX_CACHE_SIZE = 100;

const searchCache = new Map();
const pendingRequests = new Map();

// 음식 목록 추출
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
    signal: AbortSignal.timeout(20000),
  });

  if (!response.ok) {
    throw new Error(`HTTP 오류 ${response.status}`);
  }

  const text = await response.text();

  let data;

  try {
    data = JSON.parse(text);
  } catch {
    throw new Error(
      'API 응답이 JSON 형식이 아닙니다: ' + text.slice(0, 300)
    );
  }

  if (data?.header?.resultCode !== '00') {
    throw new Error(
      `API 오류 ${data?.header?.resultCode}: ${data?.header?.resultMsg}`
    );
  }

  return getItems(data);
}

// 검색 결과 저장
function saveCache(key, data) {
  if (searchCache.size >= MAX_CACHE_SIZE) {
    const oldestKey = searchCache.keys().next().value;

    if (oldestKey) {
      searchCache.delete(oldestKey);
    }
  }

  searchCache.set(key, {
    data,
    expiresAt: Date.now() + CACHE_TIME,
  });
}

// 음식 검색 API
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

    const cacheKey = name.replace(/\s+/g, ' ').toLowerCase();

    // 캐시 확인
    const cached = searchCache.get(cacheKey);

    if (cached && cached.expiresAt > Date.now()) {
      // 최근 사용한 캐시를 뒤로 이동
      searchCache.delete(cacheKey);
      searchCache.set(cacheKey, cached);

      return res.json({
        ...cached.data,
        cached: true,
      });
    }

    if (cached) {
      searchCache.delete(cacheKey);
    }

    // 같은 검색어의 중복 요청 방지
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
        .then((items) => {
          const result = {
            success: true,
            totalCount: items.length,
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

    if (!res.headersSent) {
      res.json({
        ...result,
        cached: false,
      });
    }
  } catch (error) {
    console.error('음식 검색 오류:', error.message);

    if (!res.headersSent) {
      res.status(500).json({
        success: false,
        message: error.message,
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
