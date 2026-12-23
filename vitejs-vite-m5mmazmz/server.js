import 'dotenv/config';
import express from 'express';
import cors from 'cors';

const app = express();

app.use(cors());
app.use(express.json());

// 공식 API 주소: Info03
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
      throw new Error('.env 파일의 FOOD_API_KEY를 확인해 주세요.');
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

const PORT = process.env.PORT || 3001;

app.listen(PORT, () => {
  console.log(`MealMate API 서버 실행 중: ${PORT}`);
});
