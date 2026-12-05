import { describe, expect, it } from "vitest";
import { parseCnpj, parseCpf, parseDocument } from "@/lib/cpf";

describe("documento de cobrança", () => {
  it("valida CNPJ pelos dígitos verificadores", () => {
    expect(parseCnpj("11.222.333/0001-81")).toBe("11222333000181");
    expect(parseCnpj("11.222.333/0001-82")).toBeNull();
    expect(parseCnpj("00000000000000")).toBeNull();
  });

  it("aceita CPF ou CNPJ e recusa o resto", () => {
    expect(parseDocument("529.982.247-25")).toBe(parseCpf("52998224725"));
    expect(parseDocument("11222333000181")).toBe("11222333000181");
    expect(parseDocument("123")).toBeNull();
  });
});
