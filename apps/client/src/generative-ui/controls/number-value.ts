export function parseWidgetNumber(text: string, min: number, max: number): number | undefined {
  const decimal = text.trim();
  if (decimal.length > 32 || !/^[+-]?(?:\d+(?:[.,]\d*)?|[.,]\d+)(?:e[+-]?\d+)?$/i.test(decimal))
    return undefined;
  const number = Number(decimal.replace(',', '.'));
  return Number.isFinite(number) && number >= min && number <= max ? number : undefined;
}
