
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

function getItems(data) {
  const body = data?.body;
  const items = body?.items?.item ?? body?.items;

  if (!items) return [];
  return Array.isArray(items) ? items : [items];
}

async function searchAPI(params) {
  const url = `${API_URL}?${params.toString()}`;
  const response = await fetch(url);
  const text = await response.text();

  let data;

  try {
    data = JSON.parse(text);
  } catch {
    throw new Error('API 응답이 JSON 형식이 아닙니다: ' + text.slice(0, 300));
  }

  if (!response.ok) {
    throw new Error(`HTTP 오류 ${response.status}: ${text.slice(0, 300)}`);
  }

  if (data?.header?.resultCode !== '00') {
    throw new Error(
      `API 오류 ${data?.header?.resultCode}: ${data?.header?.resultMsg}`
    );
  }

  return getItems(data);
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

    const [foodItems, makerItems] = await Promise.all([
      searchAPI(foodParams),
      searchAPI(makerParams),
    ]);

    const uniqueItems = [
      ...new Map(
        [...foodItems, ...makerItems].map((item) => [
          item.FOOD_CD || item.FOOD_NM_KR,
          item,
        ])
      ).values(),
    ];

    res.json({
      success: true,
      totalCount: uniqueItems.length,
      items: uniqueItems,
    });
  } catch (error) {
    console.error('음식 검색 오류:', error.message);

    res.status(500).json({
      success: false,
      message: error.message,
    });
  }
});

// Vite로 빌드한 웹 화면 제공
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

// Render가 지정하는 포트 사용
const PORT = process.env.PORT || 3001;

app.listen(PORT, '0.0.0.0', () => {
  console.log(`MealMate 서버 실행 중: ${PORT}`);
});


app.listen(PORT, () => {
  console.log(`MealMate API 서버 실행 중: ${PORT}`);
});
