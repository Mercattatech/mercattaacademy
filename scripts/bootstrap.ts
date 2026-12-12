import { spawnSync } from "node:child_process";

function runNpmScript(script: string): number {
  const result = spawnSync("npm", ["run", script], {
    stdio: "inherit",
    env: process.env,
  });
  if (result.error) {
    console.error(`Erro ao executar npm run ${script}:`, result.error.message);
    return 1;
  }
  return result.status ?? 1;
}

function main(): void {
  if (runNpmScript("db:ensure") !== 0) {
    console.error("Falha crítica em db:ensure.");
    process.exit(1);
  }

  if (runNpmScript("storage:init") !== 0) {
    console.warn("Aviso: storage:init falhou ou expirou; seguindo com as migrations.");
  }

  if (runNpmScript("db:migrate") !== 0) {
    console.error("Falha crítica em db:migrate.");
    process.exit(1);
  }

  const masterEmail = process.env.MASTER_EMAIL?.trim();
  const masterPassword = process.env.MASTER_PASSWORD?.trim();
  if (masterEmail && masterPassword) {
    console.log("Configurando conta Master...");
    if (runNpmScript("seed:master") !== 0) {
      console.warn("Aviso: seed:master não concluiu (verifique MASTER_EMAIL/MASTER_PASSWORD); seguindo.");
    }
  }
}

main();
