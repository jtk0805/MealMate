import 'dotenv/config';
import express from 'express';
import cors from 'cors';

const app = express();

app.use(cors());
app.use(express.json());

app.get('/api/foods', async (req, res) => {
  try {
    const { name } = req.query;

    if (!name) {
      return res.status(400).json({
        message: '음식 이름을 입력해 주세요.',
      });
    }

    const params = new URLSearchParams({
      serviceKey: process.env.FOOD_API_KEY,
      pageNo: '1',
      numOfRows: '10',
      type: 'json',
      FOOD_NM_KR: name,
    });

    const url =
      'https://apis.data.go.kr/1471000/FoodNtrCpntDbInfo02/getFoodNtrCpntDbInq03?' +
      params.toString();

    const response = await fetch(url);
    const data = await response.json();

    res.json(data);
  } catch (error) {
    console.error(error);
    res.status(500).json({
      message: '음식 검색에 실패했습니다.',
    });
  }
});

const PORT = process.env.PORT || 3001;

app.listen(PORT, () => {
  console.log(`서버 실행 중: ${PORT}`);
});
