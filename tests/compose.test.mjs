// Prova dell'installazione a microservizi (deploy/compose): sintassi, simulazione (--dry-run) e coerenza dei file.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync, readFileSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const dir = fileURLToPath(new URL("../deploy/compose/", import.meta.url));
const haBash = spawnSync("bash", ["--version"]).status === 0;
const opt = { skip: !haBash && "bash non disponibile" };
const tmp = mkdtempSync(join(tmpdir(), "jarvis-compose-"));
const SIS = {
  debian12: 'PRETTY_NAME="Debian GNU/Linux 12 (bookworm)"\nID=debian\nVERSION_ID="12"\n',
  rocky9: 'PRETTY_NAME="Rocky Linux 9.4"\nID="rocky"\nID_LIKE="rhel centos fedora"\nVERSION_ID="9.4"\n',
  arch: 'PRETTY_NAME="Arch Linux"\nID=arch\n',
};
for (const [n, t] of Object.entries(SIS)) writeFileSync(join(tmp, n), t);
const prova = (sistema, ...args) =>
  spawnSync("bash", [join(dir, "install.sh"), "--dry-run", ...args], { encoding: "utf8", env: { ...process.env, JARVIS_OS_RELEASE: join(tmp, sistema) } });
const leggi = (f) => readFileSync(join(dir, f), "utf8");

test("script compose: sintassi valida", opt, () => {
  for (const f of readdirSync(dir).filter((x) => x.endsWith(".sh"))) {
    const r = spawnSync("bash", ["-n", join(dir, f)], { encoding: "utf8" });
    assert.equal(r.status, 0, `${f}: ${r.stderr}`);
  }
});

test("docker-compose.yml: i cinque servizi, profili, nginx con indirizzo fisso", () => {
  const y = leggi("docker-compose.yml");
  for (const s of ["nginx", "jarvis", "freellmapi", "homeassistant", "voicestudio", "ollama"]) assert.match(y, new RegExp(`^  ${s}:`, "m"), s);
  for (const p of ["freellmapi", "homeassistant", "voicestudio", "ollama"]) assert.match(y, new RegExp(`profiles: \\[${p}\\]`));
  assert.match(y, /ipv4_address: 172\.28\.0\.2/);
  assert.match(y, /FREELLM_URL: http:\/\/freellmapi:3001\/v1/);
  assert.match(y, /VOICESTUDIO_URL: http:\/\/voicestudio:3900/);
  assert.match(y, /OLLAMA_BASE_URL: http:\/\/ollama:11434/);
  assert.match(y, /\.\/stato\/freellmapi:\/xdg\/FreeLLMAPI/); // Jarvis trova la chiave di FreeLLMAPI
  assert.doesNotMatch(y, /privileged|network_mode: host/);
});

test("nginx.conf: quattro porte HTTPS, servizi risolti a ogni richiesta, nessuna password", () => {
  const n = leggi("nginx.conf");
  for (const p of [443, 3443, 8443, 3943]) assert.match(n, new RegExp(`listen ${p} ssl;`));
  assert.match(n, /resolver 127\.0\.0\.11/);
  assert.doesNotMatch(n, /auth_basic/);
  for (const u of ["jarvis:4173", "freellmapi:3001", "homeassistant:8123", "voicestudio:3900"]) assert.ok(n.includes(`http://${u}`), u);
  assert.equal((n.match(/proxy_set_header Host \$http_host;/g) || []).length, 4);
});

test("Home Assistant si fida solo dell'indirizzo fisso di nginx", () => {
  const i = leggi("install.sh");
  assert.match(i, /trusted_proxies:\n\s+- 172\.28\.0\.0\/24/);
});

test("install.sh --dry-run: Debian 12 e Rocky 9 con tutti i servizi", opt, () => {
  for (const s of ["debian12", "rocky9"]) {
    const r = prova(s);
    assert.equal(r.status, 0, r.stderr + r.stdout);
    const o = r.stdout;
    assert.match(o, /COMPOSE_PROFILES|\.env/);
    assert.match(o, /build/);
    assert.match(o, /up -d/);
    assert.match(o, /alexa_media/);
    assert.match(o, /ha-link\.mjs/);
    assert.match(o, /:3943/);
    assert.match(o, /jarvis-stack-backup\.timer/);
    assert.doesNotMatch(o, /htpasswd|auth_basic/i);
  }
});

test("opzioni: senza Home Assistant, con Ollama, errori", opt, () => {
  const senza = prova("debian12", "--no-homeassistant", "--no-voicestudio", "--no-freellmapi");
  assert.equal(senza.status, 0, senza.stderr);
  assert.doesNotMatch(senza.stdout, /alexa_media|ha-link|3943|setup code/);
  assert.match(prova("debian12").stdout, /ollama pull gemma3:1b/); // di serie c'è tutto, Ollama compreso
  assert.match(prova("debian12", "--model", "qwen2.5:1.5b").stdout, /ollama pull qwen2\.5:1\.5b/);
  assert.doesNotMatch(prova("debian12", "--no-ollama").stdout, /ollama pull/);
  assert.notEqual(prova("debian12", "--boh").status, 0);
  assert.notEqual(prova("arch").status, 0);
});

test("compose: l'IP fisso di nginx non può essere preso dagli altri contenitori (ip_range separato)", () => {
  const y = readFileSync(new URL("../deploy/compose/docker-compose.yml", import.meta.url), "utf8");
  assert.match(y, /ipv4_address: 172\.28\.0\.2/);
  assert.match(y, /ip_range: 172\.28\.0\.128\/25/);
});

test("compose: info.sh esiste, mostra setup code e chiave VoiceStudio; install.sh lo richiama in fondo", () => {
  const info = readFileSync(join(dir, "info.sh"), "utf8");
  assert.match(info, /setup code/);
  assert.match(info, /OMNIVOICE_API_KEY/);
  const inst = readFileSync(join(dir, "install.sh"), "utf8");
  assert.match(inst, /info\.sh/);
  assert.equal(spawnSync("bash", ["-n", join(dir, "info.sh")]).status, 0);
});

test("compose: update.sh rilancia install.sh con le scelte salvate; install.sh ripara da solo vecchie installazioni", () => {
  const up = readFileSync(join(dir, "update.sh"), "utf8");
  assert.match(up, /exec "\$QUI\/install\.sh"/);
  assert.match(up, /--no-voicestudio/);
  const inst = readFileSync(join(dir, "install.sh"), "utf8");
  assert.match(inst, /172\.28\.0\.0\/24/);          // migra trusted_proxies
  assert.match(inst, /172\.28\.0\.128\/25/);        // ricrea la rete vecchia
  assert.match(inst, /HA_RIAVVIO/);
});

test("compose: nginx non manda X-Forwarded-For a Home Assistant e viene ricaricato dopo l'avvio", () => {
  const n = readFileSync(join(dir, "nginx.conf"), "utf8");
  const blocco = n.slice(n.indexOf("listen 8443"), n.indexOf("listen 3943"));
  assert.match(blocco, /proxy_set_header X-Forwarded-For "";/);
  assert.doesNotMatch(blocco, /\$proxy_add_x_forwarded_for/);
  assert.match(readFileSync(join(dir, "install.sh"), "utf8"), /force-recreate --no-deps nginx/);
});
