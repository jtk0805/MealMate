import { useEffect, useRef, useState } from 'react';
import './App.css';

type MealType = '아침' | '점심' | '저녁' | '간식';
type MealFilter = '전체' | MealType;
type Unit = 'g' | 'ml';

type Nutrition = {
  calories?: number;
  protein?: number;
  carbs?: number;
  fat?: number;
};

type Meal = {
  id: number;
  type: MealType;
  food: string;
  serving?: number;
  amount?: number;
  amountUnit?: Unit;
  referenceAmount?: number;
  referenceUnit?: Unit;
  nutrition?: Nutrition;
};

type CustomFood = {
  name: string;
  nutrition: Nutrition;
  updatedAt: number;
};

type SavedData = {
  meals: Meal[];
  waterLiters: number;
  legacyWaterCups: number;
};

type ApiFood = {
  FOOD_CD?: string;
  FOOD_NM_KR?: string;
  SERVING_SIZE?: string;
  AMT_NUM1?: string | number;
  AMT_NUM3?: string | number;
  AMT_NUM4?: string | number;
  AMT_NUM6?: string | number;
};

type DayStats = {
  date: string;
  label: string;
  mealCount: number;
  water: number;
  legacyWaterCups: number;
  nutrition: Required<Nutrition>;
};

type FoodGroup =
  | '곡류'
  | '단백질'
  | '채소'
  | '과일'
  | '유제품';

const mealTypes: MealType[] = ['아침', '점심', '저녁', '간식'];
const filters: MealFilter[] = ['전체', ...mealTypes];
const weekDays = ['일', '월', '화', '수', '목', '금', '토'];

const foodDatabase: Record<string, number> = {
  김밥: 450,
  참치김밥: 500,
  라면: 500,
  비빔밥: 550,
  제육볶음: 600,
  불고기: 550,
  된장찌개: 200,
  김치찌개: 250,
  볶음밥: 550,
  돈가스: 700,
  떡볶이: 400,
  삼각김밥: 200,
  샌드위치: 350,
  햄버거: 550,
  피자: 280,
  치킨: 300,
  밥: 300,
  계란: 80,
  바나나: 100,
  사과: 95,
  요거트: 120,
  우유: 130,
};

const foodGroupKeywords: Record<FoodGroup, string[]> = {
  곡류: [
    '밥', '쌀', '빵', '면', '국수', '라면', '떡',
    '김밥', '비빔밥', '볶음밥', '샌드위치', '피자',
    '파스타', '시리얼', '죽', '오트밀'
  ],
  단백질: [
    '고기', '소고기', '돼지고기', '닭', '생선',
    '참치', '계란', '달걀', '두부', '콩',
    '치킨', '돈가스', '불고기', '제육', '햄',
    '새우', '오징어', '연어', '고등어'
  ],
  채소: [
    '채소', '나물', '김치', '시금치', '상추',
    '샐러드', '브로콜리', '당근', '양파',
    '버섯', '오이', '배추', '파', '양배추',
    '콩나물', '무', '호박', '가지'
  ],
  과일: [
    '사과', '바나나', '딸기', '포도', '귤',
    '오렌지', '수박', '복숭아', '과일', '배',
    '키위', '망고', '블루베리', '토마토'
  ],
  유제품: [
    '우유', '요거트', '요구르트', '치즈',
    '유제품', '아이스크림'
  ],
};

const foodGroupSuggestions: Record<FoodGroup, string> = {
  곡류: '밥, 빵, 국수 등 곡류를 곁들여 보세요.',
  단백질: '달걀, 두부, 생선 등의 음식을 고려해 보세요.',
  채소: '나물이나 샐러드 등 채소 반찬을 추가해 보세요.',
  과일: '사과나 바나나 같은 과일을 곁들여 보세요.',
  유제품: '우유나 요거트 등을 선택해 볼 수 있어요.',
};

// 음식 검색 캐시
const FOOD_SEARCH_CACHE_TIME = 7 * 24 * 60 * 60 * 1000; // 7일
const EMPTY_SEARCH_CACHE_TIME = 30 * 60 * 1000; // 결과 없음은 30분
const MAX_FOOD_CACHE_SIZE = 50; // 기록 저장 공간을 차지하지 않도록 제한
const FOOD_CACHE_KEY = 'mealmate-search-cache';

const foodSearchCache = new Map<
  string,
  { items: ApiFood[]; expiresAt: number }
>();

const foodSearchPending = new Map<string, Promise<ApiFood[]>>();

// 저장해 둔 검색 결과 불러오기 (새로고침·서버 휴면 후에도 사용)
try {
  const saved = JSON.parse(localStorage.getItem(FOOD_CACHE_KEY) ?? '[]');

  for (const [key, value] of saved) {
    if (Array.isArray(value?.items) && value.expiresAt > Date.now()) {
      foodSearchCache.set(key, value);
    }
  }
} catch {
  // 저장된 캐시가 없거나 손상되면 빈 캐시로 시작
}

function persistFoodCache() {
  try {
    localStorage.setItem(
      FOOD_CACHE_KEY,
      JSON.stringify(
        [...foodSearchCache].filter(([, value]) => value.items.length > 0)
      )
    );
  } catch {
    // 저장 공간이 부족하면 검색 캐시만 지움
    localStorage.removeItem(FOOD_CACHE_KEY);
  }
}

function analyzeFoodGroups(meals: Meal[]): FoodGroup[] {
  const found = new Set<FoodGroup>();

  meals.forEach((meal) => {
    const name = meal.food.replace(/\s+/g, '').toLowerCase();

    (
      Object.entries(foodGroupKeywords) as [
        FoodGroup,
        string[]
      ][]
    ).forEach(([group, keywords]) => {
      if (
        keywords.some((keyword) =>
          name.includes(keyword.replace(/\s+/g, '').toLowerCase())
        )
      ) {
        found.add(group);
      }
    });
  });

  return Array.from(found);
}

function getCoachFeedback(groups: FoodGroup[], meals: Meal[]) {
  const allGroups: FoodGroup[] = [
    '곡류',
    '단백질',
    '채소',
    '과일',
    '유제품',
  ];

  if (meals.length === 0) {
    return {
      title: '아직 식사 기록이 없어요.',
      message: '음식을 기록하면 식품군을 분석해 드릴게요.',
      suggestion: '먼저 오늘 먹은 음식을 기록해 보세요.',
      missing: allGroups,
    };
  }

  const missing = allGroups.filter(
    (group) => !groups.includes(group)
  );

  if (missing.length === 0) {
    return {
      title: '다양한 식품군이 기록되어 있어요!',
      message: '오늘 기록에서 5가지 식품군이 모두 확인됩니다.',
      suggestion:
        '다양한 음식을 즐기고 균형 잡힌 식사 습관을 이어가 보세요.',
      missing: [],
    };
  }

  return {
    title: '다음 식사에서 다양성을 더해 보세요.',
    message: `오늘 기록에서는 ${missing.join(', ')} 식품군이 확인되지 않았어요.`,
    suggestion: foodGroupSuggestions[missing[0]],
    missing,
  };
}

function formatDate(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(
    2,
    '0'
  )}-${String(date.getDate()).padStart(2, '0')}`;
}

function getToday() {
  return formatDate(new Date());
}

function loadSavedData(date: string): SavedData {
  try {
    const saved = localStorage.getItem(`mealmate-${date}`);

    if (saved) {
      const parsed = JSON.parse(saved);

      return {
        meals: Array.isArray(parsed.meals) ? parsed.meals : [],
        waterLiters:
          typeof parsed.waterLiters === 'number'
            ? Math.max(0, parsed.waterLiters)
            : 0,
        legacyWaterCups:
          typeof parsed.water === 'number' && parsed.waterLiters === undefined
            ? Math.max(0, parsed.water)
            : typeof parsed.legacyWaterCups === 'number'
              ? Math.max(0, parsed.legacyWaterCups)
              : 0,
      };
    }
  } catch (error) {
    console.error('기록을 불러오지 못했습니다.', error);
  }

  return { meals: [], waterLiters: 0, legacyWaterCups: 0 };
}

function getNutritionTotal(meals: Meal[]): Required<Nutrition> {
  return meals.reduce(
    (total, meal) => {
      total.calories += meal.nutrition?.calories ?? 0;
      total.protein += meal.nutrition?.protein ?? 0;
      total.carbs += meal.nutrition?.carbs ?? 0;
      total.fat += meal.nutrition?.fat ?? 0;
      return total;
    },
    { calories: 0, protein: 0, carbs: 0, fat: 0 }
  );
}

function getWeeklyStats(selectedDate: string): DayStats[] {
  const [year, month, day] = selectedDate.split('-').map(Number);
  const endDate = new Date(year, month - 1, day);

  return Array.from({ length: 7 }, (_, index) => {
    const date = new Date(endDate);
    date.setDate(endDate.getDate() - (6 - index));

    const key = formatDate(date);
    const data = loadSavedData(key);

    return {
      date: key,
      label: `${date.getMonth() + 1}/${date.getDate()}`,
      mealCount: data.meals.length,
      water: data.waterLiters,
      legacyWaterCups: data.legacyWaterCups,
      nutrition: getNutritionTotal(data.meals),
    };
  });
}

function readNumber(value?: string | number): number | undefined {
  if (value === undefined || value === null || value === '') return undefined;

  const number = Number(value);

  return Number.isFinite(number) ? number : undefined;
}

function parseServingSize(
  value?: string
): { amount: number; unit: Unit } | null {
  if (!value) return null;

  const normalized = value.replace(/,/g, '').toLowerCase();
  const match = normalized.match(/(\d+(?:\.\d+)?)\s*(kg|g|ml|㎖|l|㎏)/i);

  if (!match) return null;

  let amount = Number(match[1]);
  const rawUnit = match[2].toLowerCase();

  if (!Number.isFinite(amount) || amount <= 0) return null;

  if (rawUnit === 'kg' || rawUnit === '㎏') amount *= 1000;
  if (rawUnit === 'l') amount *= 1000;

  return {
    amount,
    unit:
      rawUnit === 'kg' || rawUnit === 'g' || rawUnit === '㎏' ? 'g' : 'ml',
  };
}

function multiplyNutrition(nutrition: Nutrition, ratio: number): Nutrition {
  return {
    calories:
      nutrition.calories !== undefined
        ? Math.round(nutrition.calories * ratio)
        : undefined,
    protein:
      nutrition.protein !== undefined
        ? Math.round(nutrition.protein * ratio * 10) / 10
        : undefined,
    carbs:
      nutrition.carbs !== undefined
        ? Math.round(nutrition.carbs * ratio * 10) / 10
        : undefined,
    fat:
      nutrition.fat !== undefined
        ? Math.round(nutrition.fat * ratio * 10) / 10
        : undefined,
  };
}

function getApiNutrition(item: ApiFood): Nutrition {
  return {
    calories: readNumber(item.AMT_NUM1),
    protein: readNumber(item.AMT_NUM3),
    fat: readNumber(item.AMT_NUM4),
    carbs: readNumber(item.AMT_NUM6),
  };
}

function normalizeFoodName(value?: string): string {
  return (value ?? '').replace(/\s+/g, '').toLocaleLowerCase();
}

function sortApiFoods(items: ApiFood[], query: string): ApiFood[] {
  const normalizedQuery = normalizeFoodName(query);

  return [...items].sort((a, b) => {
    const aExact = normalizeFoodName(a.FOOD_NM_KR) === normalizedQuery;
    const bExact = normalizeFoodName(b.FOOD_NM_KR) === normalizedQuery;

    return Number(bExact) - Number(aExact);
  });
}

function extractApiItems(result: any): ApiFood[] {
  const items =
    result?.items ??
    result?.body?.items?.item ??
    result?.body?.items ??
    result?.data?.body?.items?.item ??
    result?.data?.body?.items ??
    result?.data?.data?.body?.items?.item ??
    result?.data?.data?.body?.items ??
    [];

  if (!Array.isArray(items)) {
    if (items && typeof items === 'object') {
      return [items as ApiFood];
    }

    return [];
  }

  return items;
}

// 캐시를 이용한 음식 검색
async function fetchFoodResults(name: string): Promise<ApiFood[]> {
  const query = name.trim();
  const cacheKey = query.replace(/\s+/g, ' ').toLowerCase();

  if (!cacheKey) return [];

  // 캐시 확인
  const cached = foodSearchCache.get(cacheKey);

  if (cached && cached.expiresAt > Date.now()) {
    // 최근 사용한 항목으로 이동
    foodSearchCache.delete(cacheKey);
    foodSearchCache.set(cacheKey, cached);

    return cached.items;
  }

  if (cached) {
    foodSearchCache.delete(cacheKey);
  }

  // 이미 진행 중인 동일 검색 요청 확인
  const pending = foodSearchPending.get(cacheKey);

  if (pending) {
    return pending;
  }

  const request = (async () => {
    const response = await fetch(
      `/api/foods?name=${encodeURIComponent(query)}`
    );

    const result = await response.json();

    if (!response.ok || result?.success === false) {
      throw new Error(
        result?.message || '검색 요청에 실패했습니다.'
      );
    }

    const items = extractApiItems(result);

    const validItems = items.filter(
      (item: ApiFood) =>
        item.FOOD_NM_KR && readNumber(item.AMT_NUM1) !== undefined
    );

    const sortedItems = sortApiFoods(validItems, query);

    // 캐시 크기 관리
    while (foodSearchCache.size >= MAX_FOOD_CACHE_SIZE) {
      const oldestKey = foodSearchCache.keys().next().value;

      if (oldestKey === undefined) break;

      foodSearchCache.delete(oldestKey);
    }

    // 결과 저장
    foodSearchCache.set(cacheKey, {
      items: sortedItems,
      expiresAt:
        Date.now() +
        (sortedItems.length
          ? FOOD_SEARCH_CACHE_TIME
          : EMPTY_SEARCH_CACHE_TIME),
    });
    persistFoodCache();

    return sortedItems;
  })();

  foodSearchPending.set(cacheKey, request);

  try {
    return await request;
  } finally {
    foodSearchPending.delete(cacheKey);
  }
}

function App() {
  const today = getToday();

  const [selectedDate, setSelectedDate] = useState(today);
  const [initialData] = useState(() => loadSavedData(today));
  const [loadedDate, setLoadedDate] = useState(today);

  const [meals, setMeals] = useState<Meal[]>(initialData.meals);
  const [food, setFood] = useState('');

  const foodNameRef = useRef('');

  const updateFoodName = (value: string) => {
    foodNameRef.current = value;
    setFood(value);
  };

  const [mealType, setMealType] = useState<MealType>('아침');
  const [amount, setAmount] = useState('100');
  const [manualCalories, setManualCalories] = useState('');
  const [manualProtein, setManualProtein] = useState('');
  const [manualCarbs, setManualCarbs] = useState('');
  const [manualFat, setManualFat] = useState('');

  const [customFoods, setCustomFoods] = useState<CustomFood[]>(() => {
    try {
      const saved = localStorage.getItem('mealmate-custom-foods');
      const parsed = saved ? JSON.parse(saved) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  });

  const [water, setWater] = useState(String(initialData.waterLiters));
  const [legacyWaterCups, setLegacyWaterCups] = useState(
    initialData.legacyWaterCups
  );

  const [editingId, setEditingId] = useState<number | null>(null);
  const [editFood, setEditFood] = useState('');
  const [editMealType, setEditMealType] = useState<MealType>('아침');
  const [editAmount, setEditAmount] = useState('100');
  const [editApiFoods, setEditApiFoods] = useState<ApiFood[]>([]);
  const [selectedEditApiFood, setSelectedEditApiFood] =
    useState<ApiFood | null>(null);
  const [isEditSearching, setIsEditSearching] = useState(false);
  const [editSearchError, setEditSearchError] = useState('');

  const [filterType, setFilterType] = useState<MealFilter>('전체');
  const [searchText, setSearchText] = useState('');
  const [apiFoods, setApiFoods] = useState<ApiFood[]>([]);
  const [selectedApiFood, setSelectedApiFood] = useState<ApiFood | null>(null);
  const [isSearching, setIsSearching] = useState(false);
  const [searchError, setSearchError] = useState('');
  const [isPreSearching, setIsPreSearching] = useState(false);

  const [calendarMonth, setCalendarMonth] = useState(() => {
    const [year, month] = today.split('-').map(Number);
    return new Date(year, month - 1, 1);
  });

  // 입력하는 동안 미리 검색
  useEffect(() => {
    const query = food.trim();

    // 조합 중인 낱자(예: "김ㅂ")는 요청하지 않음
    if (!query || selectedApiFood || /[ㄱ-ㅎㅏ-ㅣ]/.test(query)) {
      setApiFoods([]);
      return;
    }

    let cancelled = false;

    const timer = window.setTimeout(async () => {
      setIsPreSearching(true);

      try {
        const items = await fetchFoodResults(query);

        if (
          !cancelled &&
          foodNameRef.current.trim() === query
        ) {
          setApiFoods(items);
          setSearchError(
            items.length === 0 ? '검색된 음식이 없습니다.' : ''
          );
        }
      } catch (error) {
        if (!cancelled) {
          console.error('미리 검색 오류:', error);
        }
      } finally {
        if (!cancelled) setIsPreSearching(false);
      }
    }, 250);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      setIsPreSearching(false);
    };
  }, [food, selectedApiFood]);

  const matchedFood = Object.keys(foodDatabase).find(
    (name) => name.toLowerCase() === food.trim().toLowerCase()
  );

  const baseCalories = matchedFood ? foodDatabase[matchedFood] : undefined;

  const reference = selectedApiFood
    ? parseServingSize(selectedApiFood.SERVING_SIZE)
    : null;

  const amountNumber = Number(amount);
  const validAmount = Number.isFinite(amountNumber) && amountNumber > 0;

  const amountRatio =
    reference && validAmount ? amountNumber / reference.amount : 0;

  const apiNutrition = selectedApiFood
    ? getApiNutrition(selectedApiFood)
    : undefined;

  const finalNutrition =
    apiNutrition && reference && validAmount
      ? multiplyNutrition(apiNutrition, amountRatio)
      : undefined;

  const manualNutritionInputs = [
    manualCalories,
    manualProtein,
    manualCarbs,
    manualFat,
  ];

  const hasManualNutrition = manualNutritionInputs.some(
    (value) => value.trim() !== ''
  );

  const manualNutritionValid = manualNutritionInputs.every((value) => {
    if (value.trim() === '') return true;
    const number = Number(value);
    return Number.isFinite(number) && number >= 0;
  });

  const manualNutrition: Nutrition | undefined = hasManualNutrition
    ? {
        calories:
          manualCalories.trim() === '' ? undefined : Number(manualCalories),
        protein:
          manualProtein.trim() === '' ? undefined : Number(manualProtein),
        carbs:
          manualCarbs.trim() === '' ? undefined : Number(manualCarbs),
        fat:
          manualFat.trim() === '' ? undefined : Number(manualFat),
      }
    : undefined;

  // 검색 버튼을 누르면 미리 받아 둔 결과를 우선 사용
  const searchFoodApi = async (name: string) => {
    const query = name.trim();

    if (!query) {
      setApiFoods([]);
      setSearchError('음식 이름을 입력해 주세요.');
      return;
    }

    setIsSearching(true);
    setSearchError('');
    setSelectedApiFood(null);

    try {
      const items = await fetchFoodResults(query);

      if (foodNameRef.current.trim() !== query) return;

      setApiFoods(items);

      if (items.length === 0) {
        setSearchError('검색된 음식이 없습니다.');
      }
    } catch (error) {
      console.error(error);
      setApiFoods([]);

      setSearchError(
        error instanceof Error
          ? error.message
          : '검색에 실패했습니다. API 서버를 확인해 주세요.'
      );
    } finally {
      setIsSearching(false);
    }
  };

  useEffect(() => {
    try {
      localStorage.setItem(
        'mealmate-custom-foods',
        JSON.stringify(customFoods)
      );
    } catch (error) {
      console.error('직접 등록한 음식 정보를 저장하지 못했습니다.', error);
    }
  }, [customFoods]);

  const chooseApiFood = (item: ApiFood) => {
    setSelectedApiFood(item);
    updateFoodName(item.FOOD_NM_KR ?? '');

    const parsed = parseServingSize(item.SERVING_SIZE);

    setAmount(parsed ? String(parsed.amount) : '100');
    setManualCalories('');
    setManualProtein('');
    setManualCarbs('');
    setManualFat('');
    setApiFoods([]);
    setSearchError('');
  };

  useEffect(() => {
    if (selectedDate === loadedDate) return;

    const data = loadSavedData(selectedDate);

    setMeals(data.meals);
    setWater(String(data.waterLiters));
    setLegacyWaterCups(data.legacyWaterCups);
    setLoadedDate(selectedDate);
    setEditingId(null);
    setFilterType('전체');
    setSearchText('');
  }, [selectedDate, loadedDate]);

  useEffect(() => {
    if (loadedDate !== selectedDate) return;

    const waterNumber = Number(water);

    try {
      localStorage.setItem(
        `mealmate-${selectedDate}`,
        JSON.stringify({
          meals,
          waterLiters: Number.isFinite(waterNumber)
            ? Math.max(0, waterNumber)
            : 0,
          legacyWaterCups,
        })
      );
    } catch (error) {
      console.error('기록을 저장하지 못했습니다.', error);
    }
  }, [meals, water, legacyWaterCups, selectedDate, loadedDate]);

  const addMeal = () => {
    const foodNameToSave = foodNameRef.current.trim();

    if (!foodNameToSave) {
      setSearchError('음식 이름을 입력해 주세요.');
      return;
    }

    if (selectedApiFood && !reference) {
      setSearchError(
        '식약처 기준량에서 g 또는 ml 단위를 확인할 수 없어 양을 환산할 수 없습니다.'
      );
      return;
    }

    if (selectedApiFood && !validAmount) {
      setSearchError('먹은 양을 0보다 큰 숫자로 입력해 주세요.');
      return;
    }

    if (!selectedApiFood && hasManualNutrition && !manualNutritionValid) {
      setSearchError('직접 입력한 영양정보는 0 이상의 숫자로 입력해 주세요.');
      return;
    }

    const fallbackNutrition =
      !selectedApiFood && manualNutrition
        ? manualNutrition
        : !selectedApiFood && baseCalories !== undefined
          ? { calories: baseCalories }
          : undefined;

    if (!selectedApiFood && manualNutrition) {
      const normalizedName = normalizeFoodName(foodNameToSave);

      setCustomFoods((prev) => [
        ...prev.filter(
          (item) => normalizeFoodName(item.name) !== normalizedName
        ),
        {
          name: foodNameToSave,
          nutrition: manualNutrition,
          updatedAt: Date.now(),
        },
      ]);
    }

    setMeals((prev) => [
      ...prev,
      {
        id: Date.now(),
        type: mealType,
        food: foodNameToSave,
        amount: selectedApiFood && reference ? amountNumber : undefined,
        amountUnit: reference?.unit,
        referenceAmount: reference?.amount,
        referenceUnit: reference?.unit,
        nutrition: finalNutrition ?? fallbackNutrition,
      },
    ]);

    updateFoodName('');
    setAmount('100');
    setManualCalories('');
    setManualProtein('');
    setManualCarbs('');
    setManualFat('');
    setSelectedApiFood(null);
    setApiFoods([]);
    setSearchError('');
  };

  const deleteMeal = (id: number) => {
    setMeals((prev) => prev.filter((meal) => meal.id !== id));

    if (editingId === id) cancelEdit();
  };

  const startEdit = (meal: Meal) => {
    setEditingId(meal.id);
    setEditFood(meal.food);
    setEditMealType(meal.type);
    setEditAmount(meal.amount !== undefined ? String(meal.amount) : '100');
    setEditApiFoods([]);
    setSelectedEditApiFood(null);
    setEditSearchError('');
  };

  // 수정 화면에서도 같은 캐시 사용
  const searchEditFoodApi = async () => {
    const query = editFood.trim();

    if (!query) {
      setEditSearchError('음식 이름을 입력해 주세요.');
      setEditApiFoods([]);
      return;
    }

    setIsEditSearching(true);
    setEditSearchError('');
    setSelectedEditApiFood(null);

    try {
      const items = await fetchFoodResults(query);

      setEditApiFoods(items);

      if (items.length === 0) {
        setEditSearchError('검색된 음식이 없습니다.');
      }
    } catch (error) {
      console.error(error);
      setEditApiFoods([]);

      setEditSearchError(
        error instanceof Error
          ? error.message
          : '검색에 실패했습니다. API 서버를 확인해 주세요.'
      );
    } finally {
      setIsEditSearching(false);
    }
  };

  const chooseEditApiFood = (item: ApiFood) => {
    setSelectedEditApiFood(item);
    setEditFood(item.FOOD_NM_KR ?? '');

    const parsed = parseServingSize(item.SERVING_SIZE);

    setEditAmount(parsed ? String(parsed.amount) : '100');
    setEditApiFoods([]);
    setEditSearchError('');
  };

  const saveEdit = () => {
    if (!editFood.trim() || editingId === null) return;

    const originalMeal = meals.find((meal) => meal.id === editingId);

    if (!originalMeal) return;

    const sameFood =
      editFood.trim().toLowerCase() === originalMeal.food.toLowerCase();

    if (!sameFood && !selectedEditApiFood) {
      window.alert(
        '음식을 변경하려면 식약처 검색 결과에서 새 음식을 선택해 주세요.'
      );
      return;
    }

    let updatedNutrition = originalMeal.nutrition;
    let updatedAmount = originalMeal.amount;
    let updatedUnit = originalMeal.amountUnit;
    let updatedReferenceAmount = originalMeal.referenceAmount;
    let updatedReferenceUnit = originalMeal.referenceUnit;

    if (selectedEditApiFood) {
      const editReference = parseServingSize(selectedEditApiFood.SERVING_SIZE);
      const editAmountNumber = Number(editAmount);

      if (!editReference) {
        window.alert(
          '선택한 음식의 기준량에서 g 또는 ml 단위를 확인할 수 없습니다.'
        );
        return;
      }

      if (!Number.isFinite(editAmountNumber) || editAmountNumber <= 0) {
        window.alert('먹은 양은 0보다 큰 숫자로 입력해 주세요.');
        return;
      }

      updatedNutrition = multiplyNutrition(
        getApiNutrition(selectedEditApiFood),
        editAmountNumber / editReference.amount
      );

      updatedAmount = editAmountNumber;
      updatedUnit = editReference.unit;
      updatedReferenceAmount = editReference.amount;
      updatedReferenceUnit = editReference.unit;
    }

    setMeals((prev) =>
      prev.map((meal) =>
        meal.id === editingId
          ? {
              ...meal,
              food: editFood.trim(),
              type: editMealType,
              amount: updatedAmount,
              amountUnit: updatedUnit,
              referenceAmount: updatedReferenceAmount,
              referenceUnit: updatedReferenceUnit,
              nutrition: updatedNutrition,
            }
          : meal
      )
    );

    cancelEdit();
  };

  const cancelEdit = () => {
    setEditingId(null);
    setEditFood('');
    setEditAmount('100');
    setEditApiFoods([]);
    setSelectedEditApiFood(null);
    setEditSearchError('');
  };

  const countByType = (type: MealType) =>
    meals.filter((meal) => meal.type === type).length;

  const filteredMeals = meals.filter((meal) => {
    const matchesType = filterType === '전체' || meal.type === filterType;

    const matchesSearch = meal.food
      .toLowerCase()
      .includes(searchText.trim().toLowerCase());

    return matchesType && matchesSearch;
  });

  const waterNumber = Number(water);
  const validWater = Number.isFinite(waterNumber) && waterNumber >= 0;

  const weeklyStats = getWeeklyStats(selectedDate).map((day) =>
    day.date === selectedDate
      ? {
          ...day,
          water: validWater ? waterNumber : 0,
          mealCount: meals.length,
          nutrition: getNutritionTotal(meals),
        }
      : day
  );

  const dailyNutrition = getNutritionTotal(meals);
  const foodGroups = analyzeFoodGroups(meals);
  const coachFeedback = getCoachFeedback(foodGroups, meals);
  const isToday = selectedDate === today;

  const [calendarYear, calendarMonthNumber] = [
    calendarMonth.getFullYear(),
    calendarMonth.getMonth(),
  ];

  const firstWeekday = new Date(calendarYear, calendarMonthNumber, 1).getDay();

  const daysInMonth = new Date(
    calendarYear,
    calendarMonthNumber + 1,
    0
  ).getDate();

  const calendarCells: (number | null)[] = [
    ...Array.from({ length: firstWeekday }, () => null),
    ...Array.from({ length: daysInMonth }, (_, index) => index + 1),
  ];

  while (calendarCells.length % 7 !== 0) {
    calendarCells.push(null);
  }

  const latestAllowedMonth = new Date(
    Number(today.slice(0, 4)),
    Number(today.slice(5, 7)) - 1,
    1
  );

  const canGoNextMonth = calendarMonth < latestAllowedMonth;

  const monthHasRecord = (day: number) => {
    const date = formatDate(new Date(calendarYear, calendarMonthNumber, day));
    const data = loadSavedData(date);

    return (
      data.meals.length > 0 ||
      data.waterLiters > 0 ||
      data.legacyWaterCups > 0
    );
  };

  const maxCalories = Math.max(
    1,
    ...weeklyStats.map((day) => day.nutrition.calories)
  );

  const maxWater = Math.max(0.1, ...weeklyStats.map((day) => day.water));

  const nutrientMax = {
    protein: Math.max(1, ...weeklyStats.map((day) => day.nutrition.protein)),
    carbs: Math.max(1, ...weeklyStats.map((day) => day.nutrition.carbs)),
    fat: Math.max(1, ...weeklyStats.map((day) => day.nutrition.fat)),
  };

  return (
    <div className="app">
      <header className="header">
        <h1>🥗 MealMate</h1>
        <p>나의 식사 습관을 건강하게 기록해 보세요</p>
      </header>

      <main className="container">
        <section className="card">
          <h2>📅 기록 날짜 선택</h2>

          <div className="date-control">
            <input
              type="date"
              value={selectedDate}
              max={today}
              onChange={(e) => {
                if (!e.target.value) return;

                setSelectedDate(e.target.value);

                const [year, month] = e.target.value.split('-').map(Number);

                setCalendarMonth(new Date(year, month - 1, 1));
              }}
            />

            {!isToday && (
              <button
                onClick={() => {
                  setSelectedDate(today);

                  setCalendarMonth(
                    new Date(
                      Number(today.slice(0, 4)),
                      Number(today.slice(5, 7)) - 1,
                      1
                    )
                  );
                }}
              >
                오늘로 돌아가기
              </button>
            )}
          </div>

          <p className="date-description">
            {isToday ? '오늘의 기록입니다.' : '선택한 날짜의 기록입니다.'}
          </p>
        </section>

        <section className="card">
          <h2>🗓️ 식단 달력</h2>

          <div className="calendar-heading">
            <button
              aria-label="이전 달"
              onClick={() =>
                setCalendarMonth(
                  new Date(calendarYear, calendarMonthNumber - 1, 1)
                )
              }
            >
              ‹
            </button>

            <strong>
              {calendarYear}년 {calendarMonthNumber + 1}월
            </strong>

            <button
              aria-label="다음 달"
              disabled={!canGoNextMonth}
              onClick={() =>
                setCalendarMonth(
                  new Date(calendarYear, calendarMonthNumber + 1, 1)
                )
              }
            >
              ›
            </button>
          </div>

          <div className="calendar-grid">
            {weekDays.map((day) => (
              <div className="calendar-weekday" key={day}>
                {day}
              </div>
            ))}

            {calendarCells.map((day, index) => {
              if (day === null) {
                return (
                  <div className="calendar-day blank" key={`blank-${index}`} />
                );
              }

              const date = formatDate(
                new Date(calendarYear, calendarMonthNumber, day)
              );

              const future = date > today;
              const selected = date === selectedDate;
              const hasRecord = monthHasRecord(day);

              return (
                <button
                  type="button"
                  key={date}
                  className={`calendar-day${selected ? ' selected' : ''}${
                    hasRecord ? ' has-record' : ''
                  }`}
                  disabled={future}
                  onClick={() => setSelectedDate(date)}
                >
                  <span>{day}</span>
                  {hasRecord && <i aria-label="기록 있음" />}
                </button>
              );
            })}
          </div>

          <p className="calendar-legend">
            <i /> 기록이 있는 날짜 · 날짜를 누르면 해당 식단을 볼 수 있어요.
          </p>
        </section>

        <section className="card">
          <h2>📊 식사 요약</h2>

          <div className="summary-grid">
            <div className="summary-item">
              <strong>{meals.length}</strong>
              <span>전체 기록</span>
            </div>

            {mealTypes.map((type) => (
              <div className="summary-item" key={type}>
                <strong>{countByType(type)}</strong>
                <span>{type}</span>
              </div>
            ))}
          </div>
        </section>

        <section className="card">
          <h2>🍽️ 식사 기록하기</h2>

          <div className="input-group">
            <select
              value={mealType}
              onChange={(e) => setMealType(e.target.value as MealType)}
            >
              {mealTypes.map((type) => (
                <option key={type}>{type}</option>
              ))}
            </select>

            <input
              value={food}
              onChange={(e) => {
                updateFoodName(e.target.value);
                setSelectedApiFood(null);
                setApiFoods([]);
                setManualCalories('');
                setManualProtein('');
                setManualCarbs('');
                setManualFat('');
                setSearchError('');
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') searchFoodApi(food);
              }}
              placeholder="먹은 음식을 입력하세요"
            />
          </div>

          <button
            className="add-meal-button"
            onClick={() => searchFoodApi(food)}
            disabled={!food.trim()}
          >
            {isSearching || isPreSearching ? '검색 중...' : '🔎 식약처 음식 검색'}
          </button>

          {searchError && <p className="calorie-unknown">{searchError}</p>}

          {food.trim() &&
            customFoods.some(
              (item) =>
                normalizeFoodName(item.name).includes(
                  normalizeFoodName(food)
                ) ||
                normalizeFoodName(food).includes(normalizeFoodName(item.name))
            ) && (
              <div className="api-food-results">
                <h3>💾 내가 저장한 음식</h3>
                {customFoods
                  .filter(
                    (item) =>
                      normalizeFoodName(item.name).includes(
                        normalizeFoodName(food)
                      ) ||
                      normalizeFoodName(food).includes(
                        normalizeFoodName(item.name)
                      )
                  )
                  .sort(
                    (a, b) =>
                      Number(
                        normalizeFoodName(b.name) === normalizeFoodName(food)
                      ) -
                      Number(
                        normalizeFoodName(a.name) === normalizeFoodName(food)
                      )
                  )
                  .map((item) => (
                    <button
                      type="button"
                      key={item.name}
                      onClick={() => {
                        updateFoodName(item.name);
                        setSelectedApiFood(null);
                        setManualCalories(
                          item.nutrition.calories === undefined
                            ? ''
                            : String(item.nutrition.calories)
                        );
                        setManualProtein(
                          item.nutrition.protein === undefined
                            ? ''
                            : String(item.nutrition.protein)
                        );
                        setManualCarbs(
                          item.nutrition.carbs === undefined
                            ? ''
                            : String(item.nutrition.carbs)
                        );
                        setManualFat(
                          item.nutrition.fat === undefined
                            ? ''
                            : String(item.nutrition.fat)
                        );
                        setApiFoods([]);
                        setSearchError('저장된 영양정보를 불러왔어요.');
                      }}
                    >
                      <strong>{item.name}</strong>
                      <br />
                      <small>
                        {item.nutrition.calories === undefined
                          ? '칼로리 정보 없음'
                          : `${item.nutrition.calories} kcal`}
                        {' · '}저장한 음식
                      </small>
                    </button>
                  ))}
              </div>
            )}

          {apiFoods.length > 0 && (
            <div className="api-food-results">
              <h3>식약처 검색 결과</h3>

              {apiFoods.map((item, index) => (
                <button
                  type="button"
                  key={`${item.FOOD_NM_KR}-${index}`}
                  onClick={() => chooseApiFood(item)}
                >
                  <strong>{item.FOOD_NM_KR}</strong>
                  <br />
                  <small>
                    기준량: {item.SERVING_SIZE || '정보 없음'} ·{' '}
                    {Number(item.AMT_NUM1).toLocaleString()} kcal
                  </small>
                </button>
              ))}
            </div>
          )}

          <div className="calorie-helper">
            <label htmlFor="amount">
              먹은 양 {reference ? `(${reference.unit})` : '(g 또는 ml)'}
            </label>

            <input
              id="amount"
              type="number"
              min="0.1"
              step="0.1"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              disabled={!selectedApiFood || !reference}
              placeholder="먹은 양을 입력하세요"
            />

            {reference && (
              <>
                <div className="amount-quick-buttons">
                  {[100, 150, 200, 300].map((value) => (
                    <button
                      type="button"
                      key={value}
                      className="filter-button"
                      onClick={() => setAmount(String(value))}
                    >
                      {value}
                      {reference.unit}
                    </button>
                  ))}
                </div>

                <p className="calorie-unknown">
                  식약처 기준량 {reference.amount}
                  {reference.unit}을 기준으로 영양정보를 환산합니다.
                </p>
              </>
            )}

            {selectedApiFood && !reference && (
              <p className="calorie-unknown">
                이 음식은 기준량의 g/ml 단위를 확인할 수 없어 직접 환산할 수
                없습니다.
              </p>
            )}

            {selectedApiFood && (
              <p className="calorie-result">
                선택한 음식: <strong>{selectedApiFood.FOOD_NM_KR}</strong>
                <br />
                API 기준량: {selectedApiFood.SERVING_SIZE || '정보 없음'}
              </p>
            )}

            {!selectedApiFood && baseCalories !== undefined && (
              <p className="calorie-unknown">
                식약처 검색 결과를 선택하지 않아 음식 데이터베이스의 1회 추정
                칼로리로 기록됩니다. g 단위 계산을 하려면 식약처 검색 결과를
                선택해 주세요.
              </p>
            )}

            {finalNutrition && (
              <div className="nutrition-preview">
                <h3>🥗 식약처 영양성분 정보</h3>

                <div className="nutrition-grid">
                  <div>
                    <strong>{finalNutrition.calories ?? '정보 없음'}</strong>
                    <span>칼로리 (kcal)</span>
                  </div>
                  <div>
                    <strong>{finalNutrition.protein ?? '정보 없음'}</strong>
                    <span>단백질 (g)</span>
                  </div>
                  <div>
                    <strong>{finalNutrition.carbs ?? '정보 없음'}</strong>
                    <span>탄수화물 (g)</span>
                  </div>
                  <div>
                    <strong>{finalNutrition.fat ?? '정보 없음'}</strong>
                    <span>지방 (g)</span>
                  </div>
                </div>
              </div>
            )}

            {!selectedApiFood && food.trim() && (
              <div className="nutrition-preview">
                <h3>✍️ 직접 영양정보 입력</h3>
                <p className="calorie-unknown">
                  식약처 검색 결과에 원하는 음식이 없다면 입력할 수 있어요.
                  입력한 값은 이번에 먹은 양 전체의 영양정보로 저장됩니다.
                  모르는 항목은 비워 두세요.
                </p>
                <div className="nutrition-grid">
                  <div>
                    <label htmlFor="manual-calories">칼로리 (kcal)</label>
                    <input
                      id="manual-calories"
                      type="number"
                      min="0"
                      step="0.1"
                      value={manualCalories}
                      onChange={(e) => setManualCalories(e.target.value)}
                      placeholder="예: 250"
                    />
                  </div>
                  <div>
                    <label htmlFor="manual-protein">단백질 (g)</label>
                    <input
                      id="manual-protein"
                      type="number"
                      min="0"
                      step="0.1"
                      value={manualProtein}
                      onChange={(e) => setManualProtein(e.target.value)}
                      placeholder="예: 20"
                    />
                  </div>
                  <div>
                    <label htmlFor="manual-carbs">탄수화물 (g)</label>
                    <input
                      id="manual-carbs"
                      type="number"
                      min="0"
                      step="0.1"
                      value={manualCarbs}
                      onChange={(e) => setManualCarbs(e.target.value)}
                      placeholder="예: 0"
                    />
                  </div>
                  <div>
                    <label htmlFor="manual-fat">지방 (g)</label>
                    <input
                      id="manual-fat"
                      type="number"
                      min="0"
                      step="0.1"
                      value={manualFat}
                      onChange={(e) => setManualFat(e.target.value)}
                      placeholder="예: 15"
                    />
                  </div>
                </div>
                {hasManualNutrition && manualNutritionValid && (
                  <p className="calorie-result">
                    직접 입력한 영양정보가 기록에 반영됩니다.
                  </p>
                )}
              </div>
            )}

            {!selectedApiFood && !food.trim() && (
              <p className="calorie-unknown">
                음식을 입력하고 검색하거나 영양정보를 직접 입력해 보세요.
              </p>
            )}
          </div>

          <button className="add-meal-button" onClick={addMeal}>
            기록하기
          </button>

          <p className="calorie-note">
            영양정보는 식약처 데이터의 기준량과 실제 입력한 섭취량을 비교해
            계산한 참고값입니다. 실제 음식의 조리법과 양에 따라 달라질 수
            있어요.
          </p>
        </section>

        <section className="card">
          <h2>🥗 선택한 날짜의 영양 섭취 합계</h2>

          <div className="nutrition-grid">
            <div>
              <strong>{Math.round(dailyNutrition.calories)}</strong>
              <span>칼로리 (kcal)</span>
            </div>
            <div>
              <strong>{dailyNutrition.protein.toFixed(1)}</strong>
              <span>단백질 (g)</span>
            </div>
            <div>
              <strong>{dailyNutrition.carbs.toFixed(1)}</strong>
              <span>탄수화물 (g)</span>
            </div>
            <div>
              <strong>{dailyNutrition.fat.toFixed(1)}</strong>
              <span>지방 (g)</span>
            </div>
          </div>

          <p className="calorie-note">
            식약처 영양정보가 저장된 음식의 합계입니다. 영양정보가 없는 음식은
            합계에서 제외됩니다.
          </p>
        </section>

        <section className="card">
          <h2>🤖 MealMate 스마트 식사 코치</h2>

          <p className="chart-description">
            오늘 기록한 음식의 이름을 바탕으로 식품군을 분석해요.
          </p>

          <div className="coach-status">
            <h3>{coachFeedback.title}</h3>
            <p>{coachFeedback.message}</p>
          </div>

          <h3 className="chart-subtitle">🍽️ 식품군 기록 현황</h3>

          <div className="nutrition-grid">
            {(
              ['곡류', '단백질', '채소', '과일', '유제품'] as FoodGroup[]
            ).map((group) => {
              const included = foodGroups.includes(group);

              return (
                <div key={group}>
                  <strong>{included ? '✓' : '—'}</strong>
                  <span>{group}</span>
                  <small>{included ? '기록 확인' : '기록 없음'}</small>
                </div>
              );
            })}
          </div>

          <div className="nutrition-preview">
            <h3>💡 다음 식사 제안</h3>
            <p>{coachFeedback.suggestion}</p>
          </div>

          {coachFeedback.missing.length > 0 && meals.length > 0 && (
            <div className="nutrition-preview">
              <h3>🥗 참고할 만한 음식</h3>

              {coachFeedback.missing.map((group) => (
                <p key={group}>
                  <strong>{group}</strong>: {foodGroupSuggestions[group]}
                </p>
              ))}
            </div>
          )}

          <p className="calorie-note">
            이 기능은 음식 이름에 포함된 단어를 바탕으로 식품군을 추정합니다.
            실제 재료와 조리법에 따라 분류가 달라질 수 있습니다.
            기록되지 않은 식품군이 실제로 섭취되지 않았다는 뜻은 아닙니다.
            건강 상태나 영양 결핍을 진단하는 기능은 아닙니다.
          </p>
        </section>

        <section className="card">
          <h2>🥤 물 마시기</h2>

          <div className="water-box">
            <div className="water-count">
              💧 오늘 {validWater ? waterNumber.toFixed(2) : '0.00'}L 기록
            </div>

            <label htmlFor="water-liters">오늘 마신 물의 양 (L)</label>

            <input
              id="water-liters"
              type="number"
              min="0"
              step="0.1"
              value={water}
              onChange={(e) => setWater(e.target.value)}
              placeholder="예: 1.5"
            />

            <div className="water-buttons">
              {[0.1, 0.2, 0.5].map((value) => (
                <button
                  type="button"
                  className="water-add"
                  key={value}
                  onClick={() => {
                    const current = Number(water);

                    const next =
                      Math.max(0, Number.isFinite(current) ? current : 0) +
                      value;

                    setWater(next.toFixed(2));
                  }}
                >
                  +{value}L
                </button>
              ))}

              <button
                type="button"
                className="water-remove"
                onClick={() => setWater('0')}
              >
                초기화
              </button>
            </div>

            <p>마신 물의 총량을 리터(L) 단위로 입력해 보세요.</p>

            {legacyWaterCups > 0 && (
              <p className="calorie-unknown">
                이전에 잔 단위로 저장한 물 기록 {legacyWaterCups}잔은 잔 크기를
                알 수 없어 L 통계에 포함하지 않았습니다.
              </p>
            )}

            {!validWater && (
              <p className="calorie-unknown">0 이상의 숫자를 입력해 주세요.</p>
            )}
          </div>
        </section>

        <section className="card">
          <h2>📈 주간 영양 통계</h2>

          <p className="chart-description">
            선택한 날짜를 포함한 최근 7일의 영양 섭취량입니다.
          </p>

          <h3 className="chart-subtitle">칼로리 (kcal)</h3>

          <div className="weekly-chart nutrition-chart">
            {weeklyStats.map((day) => (
              <div className="weekly-column" key={day.date}>
                <strong>{Math.round(day.nutrition.calories)}</strong>

                <div className="bar-area">
                  <div
                    className="bar"
                    style={{
                      height: `${
                        (day.nutrition.calories / maxCalories) * 100
                      }%`,
                    }}
                  />
                </div>

                <span>{day.label}</span>
              </div>
            ))}
          </div>

          {(['protein', 'carbs', 'fat'] as const).map((key) => {
            const labels = {
              protein: '단백질 (g)',
              carbs: '탄수화물 (g)',
              fat: '지방 (g)',
            };

            return (
              <div className="nutrient-stat" key={key}>
                <h3>{labels[key]}</h3>

                <div className="nutrient-days">
                  {weeklyStats.map((day) => (
                    <div className="nutrient-day" key={day.date}>
                      <div className="nutrient-track">
                        <div
                          style={{
                            height: `${
                              (day.nutrition[key] / nutrientMax[key]) * 100
                            }%`,
                          }}
                        />
                      </div>

                      <strong>{day.nutrition[key].toFixed(1)}</strong>
                      <span>{day.label}</span>
                    </div>
                  ))}
                </div>
              </div>
            );
          })}
        </section>

        <section className="card">
          <h2>💧 주간 물 섭취 통계</h2>

          <p className="chart-description">
            최근 7일 동안 날짜별로 기록한 물 섭취량입니다.
          </p>

          <div className="weekly-chart water-chart">
            {weeklyStats.map((day) => (
              <div className="weekly-column" key={day.date}>
                <strong>{day.water.toFixed(2)}L</strong>

                <div className="bar-area">
                  <div
                    className="water-bar"
                    style={{
                      height: `${(day.water / maxWater) * 100}%`,
                    }}
                  />
                </div>

                <span>{day.label}</span>
              </div>
            ))}
          </div>

          <p className="calorie-note">
            예전 잔 단위 기록은 실제 잔 용량을 알 수 없어 이 통계에서
            제외됩니다.
          </p>
        </section>

        <section className="card">
          <h2>🔎 먹은 음식 검색</h2>

          <input
            className="search-input"
            type="search"
            value={searchText}
            onChange={(e) => setSearchText(e.target.value)}
            placeholder="음식 이름을 검색하세요"
          />

          <div className="filter-buttons">
            {filters.map((filter) => (
              <button
                key={filter}
                className={
                  filterType === filter
                    ? 'filter-button active'
                    : 'filter-button'
                }
                onClick={() => setFilterType(filter)}
              >
                {filter}
              </button>
            ))}
          </div>

          {meals.length === 0 ? (
            <p className="empty">이 날짜에는 아직 기록된 식사가 없습니다.</p>
          ) : filteredMeals.length === 0 ? (
            <p className="empty">검색 결과가 없습니다.</p>
          ) : (
            <div className="meal-list">
              {filteredMeals.map((meal) => (
                <div className="meal-item" key={meal.id}>
                  {editingId === meal.id ? (
                    <div className="meal-edit-form">
                      <select
                        value={editMealType}
                        onChange={(e) =>
                          setEditMealType(e.target.value as MealType)
                        }
                      >
                        {mealTypes.map((type) => (
                          <option key={type}>{type}</option>
                        ))}
                      </select>

                      <input
                        value={editFood}
                        onChange={(e) => {
                          setEditFood(e.target.value);
                          setSelectedEditApiFood(null);
                          setEditApiFoods([]);
                          setEditSearchError('');
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') searchEditFoodApi();
                        }}
                        placeholder="음식 이름"
                      />

                      <button
                        type="button"
                        className="add-meal-button"
                        onClick={searchEditFoodApi}
                        disabled={isEditSearching || !editFood.trim()}
                      >
                        {isEditSearching ? '검색 중...' : '🔎 식약처 음식 검색'}
                      </button>

                      {editSearchError && (
                        <p className="calorie-unknown">{editSearchError}</p>
                      )}

                      {editApiFoods.length > 0 && (
                        <div className="api-food-results">
                          <h3>변경할 음식 선택</h3>

                          {editApiFoods.map((item, index) => (
                            <button
                              type="button"
                              key={`${item.FOOD_NM_KR}-${index}`}
                              onClick={() => chooseEditApiFood(item)}
                            >
                              <strong>{item.FOOD_NM_KR}</strong>
                              <br />
                              <small>
                                기준량: {item.SERVING_SIZE || '정보 없음'} ·{' '}
                                {Number(item.AMT_NUM1).toLocaleString()} kcal
                              </small>
                            </button>
                          ))}
                        </div>
                      )}

                      {selectedEditApiFood && (
                        <p className="calorie-result">
                          선택한 음식:{' '}
                          <strong>{selectedEditApiFood.FOOD_NM_KR}</strong>
                          <br />
                          기준량:{' '}
                          {selectedEditApiFood.SERVING_SIZE || '정보 없음'}
                        </p>
                      )}

                      {selectedEditApiFood &&
                        parseServingSize(selectedEditApiFood.SERVING_SIZE) && (
                          <>
                            <label className="edit-serving-label">
                              먹은 양 (
                              {
                                parseServingSize(
                                  selectedEditApiFood.SERVING_SIZE
                                )?.unit
                              }
                              )
                              <input
                                type="number"
                                min="0.1"
                                step="0.1"
                                value={editAmount}
                                onChange={(e) => setEditAmount(e.target.value)}
                              />
                            </label>

                            <div className="amount-quick-buttons">
                              {[100, 150, 200, 300].map((value) => (
                                <button
                                  type="button"
                                  key={value}
                                  className="filter-button"
                                  onClick={() => setEditAmount(String(value))}
                                >
                                  {value}
                                  {
                                    parseServingSize(
                                      selectedEditApiFood.SERVING_SIZE
                                    )?.unit
                                  }
                                </button>
                              ))}
                            </div>
                          </>
                        )}

                      {!selectedEditApiFood && (
                        <p className="calorie-unknown">
                          기존 기록의 섭취량을 g/ml로 바꾸려면 식약처에서 음식을
                          다시 검색해 선택해 주세요.
                        </p>
                      )}

                      <div className="edit-actions">
                        <button className="save-button" onClick={saveEdit}>
                          저장
                        </button>

                        <button className="cancel-button" onClick={cancelEdit}>
                          취소
                        </button>
                      </div>
                    </div>
                  ) : (
                    <>
                      <div className="meal-info">
                        <span className="meal-type">{meal.type}</span>
                        <strong>{meal.food}</strong>

                        <small className="meal-calories">
                          {meal.nutrition?.calories !== undefined
                            ? `약 ${meal.nutrition.calories} kcal`
                            : '영양정보 미입력'}
                        </small>

                        <small className="meal-nutrition">
                          먹은 양:{' '}
                          {meal.amount !== undefined
                            ? `${meal.amount}${meal.amountUnit ?? 'g'}`
                            : meal.serving !== undefined
                              ? `기존 기록 ${meal.serving}배`
                              : '양 정보 없음'}
                        </small>

                        {meal.nutrition && (
                          <small className="meal-nutrition">
                            단백질 {meal.nutrition.protein ?? '-'}g · 탄수화물{' '}
                            {meal.nutrition.carbs ?? '-'}g · 지방{' '}
                            {meal.nutrition.fat ?? '-'}g
                          </small>
                        )}
                      </div>

                      <div className="meal-actions">
                        <button
                          className="edit-button"
                          onClick={() => startEdit(meal)}
                        >
                          수정
                        </button>

                        <button
                          className="delete-button"
                          onClick={() => deleteMeal(meal.id)}
                        >
                          삭제
                        </button>
                      </div>
                    </>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="card tip-card">
          <h2>💡 오늘의 건강 팁</h2>
          <p>
            다양한 음식을 즐기고 규칙적으로 식사하며 나에게 맞는 건강한 습관을
            만들어 보세요.
          </p>
        </section>
      </main>

      <footer className="footer">
        <p>MealMate · 나를 위한 건강한 식사 기록</p>
      </footer>
    </div>
  );
}

export default App;
