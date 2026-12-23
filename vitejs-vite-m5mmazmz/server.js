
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

// 식약처 공식 API
const API_URL =
  'https://apis.data.go.kr/1471000/FoodNtrCpntDbInfo03/getFoodNtrCpntDbInq03';

// 캐시 설정
const CACHE_TIME = 5 * 60 * 1000; // 5분
const MAX_CACHE_SIZE = 100;

const searchCache = new Map();
const pendingRequests = new Map();

// API 응답에서 음식 목록 추출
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

  const text = await response.text();

  let data;

  try {
    data = JSON.parse(text);
  } catch {
    throw new Error(
      'API 응답이 JSON 형식이 아닙니다: ' + text.slice(0, 300)
    );
  }

  if (!response.ok) {
    throw new Error(
      `HTTP 오류 ${response.status}: ${text.slice(0, 300)}`
    );
  }

  if (data?.header?.resultCode !== '00') {
    throw new Error(
      `API 오류 ${data?.header?.resultCode}: ${data?.header?.resultMsg}`
    );
  }

  return getItems(data);
}

// 검색 결과 캐시에 저장
function saveCache(key, data) {
  if (searchCache.size >= MAX_CACHE_SIZE) {
    const oldestKey = searchCache.keys().next().value;
    if (oldestKey) searchCache.delete(oldestKey);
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

    // 공백을 정리한 검색어를 캐시 키로 사용
    const cacheKey = name.replace(/\s+/g, ' ').toLowerCase();

    // 기존 캐시 확인
    const cached = searchCache.get(cacheKey);

    if (cached && cached.expiresAt > Date.now()) {
      return res.json({
        ...cached.data,
        cached: true,
      });
    }

    // 만료된 캐시 삭제
    if (cached) {
      searchCache.delete(cacheKey);
    }

    // 같은 검색이 진행 중이면 기존 요청을 공유
    let request = pendingRequests.get(cacheKey);

    if (!request) {
      const commonParams = {
        serviceKey: process.env.FOOD_API_KEY,
        pageNo: '1',
        numOfRows: '30',
        type: 'json',
      };

      const foodParams = new URLSearchParams({
        ...commonParams,
        FOOD_NM_KR: name,
      });

      const makerParams = new URLSearchParams({
        ...commonParams,
        MAKER_NM: name,
      });

      request = Promise.all([
        searchAPI(foodParams),
        searchAPI(makerParams),
      ])
        .then(([foodItems, makerItems]) => {
          const uniqueItems = [
            ...new Map(
              [...foodItems, ...makerItems].map((item) => [
                item.FOOD_CD || item.FOOD_NM_KR,
                item,
              ])
            ).values(),
          ];

          const result = {
            success: true,
            totalCount: uniqueItems.length,
            items: uniqueItems,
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

    res.json({
      ...result,
      cached: false,
    });
  } catch (error) {
    console.error('음식 검색 오류:', error.message);

    res.status(500).json({
      success: false,
      message: error.name === 'TimeoutError'
        ? '식약처 API 응답 시간이 초과되었습니다. 다시 시도해 주세요.'
        : error.message,
    });
  }
});

// Vite 빌드 파일 제공
app.use(express.static(distPath));

// React 페이지 경로 처리
app.use((req, res, next) => {
  if (req.method !== 'GET' || req.path.startsWith('/api/')) {
    return next();
  }

  res.sendFile(path.join(distPath, 'index.html'), (error) => {
    if (error) next(error);
  });
});

// Render 포트 설정
const PORT = process.env.PORT || 3001;

// 서버는 반드시 한 번만 실행
app.listen(PORT, '0.0.0.0', () => {
  console.log(`MealMate 서버 실행 중: ${PORT}`);
});
