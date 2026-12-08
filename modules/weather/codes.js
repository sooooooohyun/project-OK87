// WMO 날씨 코드 → 한국어 설명과 이모지 (Open-Meteo가 주는 weather_code, 기상청 값도 kma.js가 이 코드로 바꿔 준다)
const TABLE = [
  [[0], '맑음', '☀️'],
  [[1], '대체로 맑음', '🌤️'],
  [[2], '구름 조금', '⛅'],
  [[3], '흐림', '☁️'],
  [[45, 48], '안개', '🌫️'],
  [[51, 53, 55, 56, 57], '이슬비', '🌦️'],
  [[61, 63, 65, 66, 67], '비', '🌧️'],
  [[80, 81, 82], '소나기', '🌧️'],
  [[68, 69], '비/눈', '🌨️'],
  [[71, 73, 75, 77, 85, 86], '눈', '🌨️'],
  [[95, 96, 99], '뇌우', '⛈️']
];

export function describeWeather(code) {
  const row = TABLE.find(([codes]) => codes.includes(Number(code)));
  return row ? { text: row[1], emoji: row[2] } : { text: '알 수 없음', emoji: '🌡️' };
}
