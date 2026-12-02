const fields = ['totalSales','discount','refund','posNetSales','cashSales','cardSales','emoneySales','posDeliveryTender','till'];
const instructions = [
  '한국 POS 영업마감표에서 금액을 읽는다. 명확하게 인쇄된 항목만 정수로 반환하고 불분명한 값은 null로 둔다.',
  'totalSales는 반품 차감 후 할인 전 포스 총매출, discount는 할인금액, refund는 반품금액의 절댓값이다. 반품을 총매출에서 다시 빼지 않는다.',
  'posNetSales는 할인 후 세금 포함 순매출 또는 실매출이다. 세전 공급가액, NET매출액, 부가세액은 가져오지 않는다.',
  'cashSales, cardSales, emoneySales는 포스 매출 결제수단별 금액이고 till은 시재다. 건수, 현금비매출, 실입금액은 제외한다.',
  'posDeliveryTender는 포스 결제수단란에서 현금·카드·전자화폐와 별도로 표시된 배달 결제액만 읽는다. 플랫폼 매출이나 배달 정산 입금액으로 추정하지 않는다.',
  '사진에서 배달 포함 설정을 결정하거나 금액을 재계산하지 않는다. JSON 객체만 반환한다.',
].join(' ');
function normalize(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const out = Object.fromEntries(fields.map(key => {
    let amount = value[key];
    if (key === 'refund' && Number.isSafeInteger(amount)) amount = Math.abs(amount);
    return [key, Number.isSafeInteger(amount) && amount >= 0 && amount <= 2147483647 ? amount : null];
  }));
  return Object.values(out).some(v => v !== null) ? out : null;
}
module.exports = { instructions, normalize };
