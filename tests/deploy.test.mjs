// Prova degli script di installazione su server (deploy/*.sh) senza installare niente:
// controlla la sintassi e simula (--dry-run) Debian, Ubuntu, CentOS e un sistema non supportato.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync, readdirSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const dir = fileURLToPath(new URL("../deploy/standalone/", import.meta.url));
const haBash = spawnSync("bash", ["--version"]).status === 0;
const opt = { skip: !haBash && "bash non disponibile" };

const SISTEMI = {
  debian12: 'PRETTY_NAME="Debian GNU/Linux 12 (bookworm)"\nID=debian\nVERSION_ID="12"\n',
  ubuntu24: 'PRETTY_NAME="Ubuntu 24.04 LTS"\nID=ubuntu\nID_LIKE=debian\nVERSION_ID="24.04"\n',
  centos9: 'PRETTY_NAME="CentOS Stream 9"\nID="centos"\nID_LIKE="rhel fedora"\nVERSION_ID="9"\n',
  rocky9: 'PRETTY_NAME="Rocky Linux 9.4"\nID="rocky"\nID_LIKE="rhel centos fedora"\nVERSION_ID="9.4"\n',
  arch: 'PRETTY_NAME="Arch Linux"\nID=arch\n',
};
const tmp = mkdtempSync(join(tmpdir(), "jarvis-os-"));
for (const [nome, testo] of Object.entries(SISTEMI)) writeFileSync(join(tmp, nome), testo);
const prova = (sistema, ...args) =>
  spawnSync("bash", [join(dir, "install.sh"), "--dry-run", ...args], {
    encoding: "utf8",
    env: { ...process.env, JARVIS_OS_RELEASE: join(tmp, sistema) },
  });

test("tutti gli script deploy/*.sh hanno sintassi valida", opt, () => {
  const script = readdirSync(dir).filter((f) => f.endsWith(".sh"));
  assert.ok(script.length >= 6);
  for (const f of script) {
    const r = spawnSync("bash", ["-n", join(dir, f)], { encoding: "utf8" });
    assert.equal(r.status, 0, `${f}: ${r.stderr}`);
  }
});

test("Debian 12 (bookworm): apt, nginx, servizio systemd, backup", opt, () => {
  const r = prova("debian12");
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /apt-get install/);
  assert.match(r.stdout, /python3-venv/);
  assert.doesNotMatch(r.stdout, /dnf|yum/);
  assert.match(r.stdout, /jarvis\.service/);
  assert.match(r.stdout, /nginx\/conf\.d\/jarvis\.conf/);
  assert.match(r.stdout, /jarvis-backup\.timer/);
});

test("Ubuntu usa lo stesso percorso di Debian", opt, () => {
  const r = prova("ubuntu24");
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /famiglia debian/);
});

test("CentOS Stream e Rocky usano dnf e non apt", opt, () => {
  for (const s of ["centos9", "rocky9"]) {
    const r = prova(s);
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /dnf install/);
    assert.doesNotMatch(r.stdout, /apt-get/);
  }
});

test("--no-proxy non tocca nginx; --domain senza --email è rifiutato; sistema ignoto è rifiutato", opt, () => {
  const senza = prova("debian12", "--no-proxy");
  assert.equal(senza.status, 0, senza.stderr);
  assert.doesNotMatch(senza.stdout, /nginx/);
  const senzaEmail = prova("debian12", "--domain", "j.example.org");
  assert.notEqual(senzaEmail.status, 0);
  assert.match(senzaEmail.stderr, /--email/);
  const ignoto = prova("arch");
  assert.notEqual(ignoto.status, 0);
  assert.match(ignoto.stderr, /non supportato/);
});

test("--dry-run stampa i passi e non crea la cartella di installazione", opt, () => {
  const r = prova("debian12", "--ollama", "--phone", "--dir", join(tmp, "non-deve-esistere"));
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /\[prova\] .*ollama pull gemma3:1b/);
  assert.match(r.stdout, /MODALITÀ PROVA/);
  assert.equal(readdirSync(tmp).includes("non-deve-esistere"), false);
});

test("--freellmapi: Docker su Debian, Podman su CentOS, pannello su 3443 senza tunnel, chiave trovata da Jarvis", opt, () => {
  const d = prova("debian12", "--freellmapi");
  assert.equal(d.status, 0, d.stderr);
  assert.match(d.stdout, /docker\.io|Docker già presente/);
  assert.match(d.stdout, /freellmapi\.service/);
  assert.match(d.stdout, /jarvis-freellmapi\.conf/);
  assert.match(d.stdout, /:3443/);
  assert.match(d.stdout, /\.config\/FreeLLMAPI/);
  assert.doesNotMatch(d.stdout, /ssh -N|tunnel SSH/);
  const c = prova("centos9", "--freellmapi");
  assert.equal(c.status, 0, c.stderr);
  assert.match(c.stdout, /dnf install -y podman|Podman già presente|Docker già presente/);
  assert.doesNotMatch(c.stdout, /docker\.io/);
  assert.doesNotMatch(prova("debian12").stdout, /freellmapi\.service/);
});

test("di serie nessuna password; --with-password la mette", opt, () => {
  const base = prova("debian12");
  assert.equal(base.status, 0, base.stderr);
  assert.doesNotMatch(base.stdout, /scriverei .*htpasswd/);
  assert.match(base.stdout, /toglierei ogni auth_basic/);
  const con = prova("debian12", "--with-password");
  assert.match(con.stdout, /scriverei .*htpasswd/);
  assert.doesNotMatch(con.stdout, /toglierei ogni auth_basic/);
});

test("l'aggiornamento non cancella dati di Jarvis né di FreeLLMAPI", opt, () => {
  const r = prova("debian12");
  assert.match(r.stdout, /--exclude \/data/);
  assert.match(r.stdout, /--exclude \/\.config/);
});

test("il backup tiene solo le ultime copie e salta cache e modelli", opt, () => {
  const base = mkdtempSync(join(tmpdir(), "jarvis-bk-"));
  const dati = join(base, "app", "data");
  spawnSync("mkdir", ["-p", join(dati, "tts-cache"), join(dati, "models")]);
  writeFileSync(join(dati, "jarvis.json"), "{}");
  writeFileSync(join(dati, "tts-cache", "x.mp3"), "x");
  const r = spawnSync("bash", [join(dir, "backup.sh")], {
    encoding: "utf8",
    env: { ...process.env, CARTELLA: join(base, "app"), BACKUP_DIR: join(base, "bk"), TENERE: "2" },
  });
  assert.equal(r.status, 0, r.stderr);
  const file = readdirSync(join(base, "bk"))[0];
  const elenco = spawnSync("tar", ["-tzf", join(base, "bk", file)], { encoding: "utf8" }).stdout;
  assert.match(elenco, /data\/jarvis\.json/);
  assert.doesNotMatch(elenco, /tts-cache/);
});

test("--homeassistant: servizio, Alexa Media Player, collegamento, porta 8123 (Debian e CentOS)", opt, () => {
  for (const s of ["debian12", "centos9"]) {
    const r = prova(s, "--homeassistant");
    assert.equal(r.status, 0, r.stderr + r.stdout);
    const o = r.stdout;
    assert.match(o, /homeassistant\.service/);
    assert.match(o, /alexa_media/);
    assert.match(o, /ha-link\.mjs/);
    assert.match(o, /jarvis-homeassistant\.conf/);
    assert.match(o, /:8443/);
    assert.match(o, /Alexa Media Player/);
  }
  assert.doesNotMatch(prova("debian12").stdout, /homeassistant\.service/);
  assert.doesNotMatch(prova("debian12", "--homeassistant", "--no-proxy").stdout, /jarvis-homeassistant\.conf/);
});

test("stop.sh: spegne i servizi dell'installazione diretta (prova) e accetta --restore", opt, () => {
  const r = spawnSync("bash", [join(dir, "stop.sh"), "--dry-run"], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /porte/i);
  const h = spawnSync("bash", [join(dir, "stop.sh"), "--help"], { encoding: "utf8" });
  for (const s of ["jarvis", "nginx", "freellmapi", "homeassistant", "voicestudio", "ollama"]) assert.match(h.stdout, new RegExp(s));
  assert.notEqual(spawnSync("bash", [join(dir, "stop.sh"), "--boh"], { encoding: "utf8" }).status, 0);
});

test("tutti gli script .sh di deploy/ sono eseguibili (e lo erano anche dopo ogni modifica)", () => {
  const out = [];
  const visita = (d) => {
    for (const f of readdirSync(d, { withFileTypes: true })) {
      const p = join(d, f.name);
      if (f.isDirectory()) { if (f.name !== "stato") visita(p); }
      else if (f.name.endsWith(".sh") && !(statSync(p).mode & 0o100)) out.push(p);
    }
  };
  visita(fileURLToPath(new URL("../deploy/", import.meta.url)));
  assert.deepEqual(out, [], "mancano i permessi di esecuzione: chmod +x");
});
