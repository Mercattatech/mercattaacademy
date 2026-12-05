/** Valida CPF (11 dígitos com dígitos verificadores). Devolve só os números, ou null se inválido. */
export function parseCpf(input: string): string | null {
  const d = input.replace(/\D/g, "");
  if (d.length !== 11 || /^(\d)\1{10}$/.test(d)) return null;
  const check = (len: number) => {
    let sum = 0;
    for (let i = 0; i < len; i++) sum += Number(d[i]) * (len + 1 - i);
    const r = (sum * 10) % 11;
    return r === 10 ? 0 : r;
  };
  return check(9) === Number(d[9]) && check(10) === Number(d[10]) ? d : null;
}

/** Valida CNPJ (14 dígitos com dígitos verificadores). Devolve só os números, ou null se inválido. */
export function parseCnpj(input: string): string | null {
  const d = input.replace(/\D/g, "");
  if (d.length !== 14 || /^(\d)\1{13}$/.test(d)) return null;
  const check = (len: number) => {
    const weights = len === 12 ? [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2] : [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
    const sum = weights.reduce((acc, w, i) => acc + Number(d[i]) * w, 0);
    const r = sum % 11;
    return r < 2 ? 0 : 11 - r;
  };
  return check(12) === Number(d[12]) && check(13) === Number(d[13]) ? d : null;
}

/** CPF ou CNPJ válido, só com números; null se nenhum dos dois. */
export function parseDocument(input: string): string | null {
  return parseCpf(input) ?? parseCnpj(input);
}
