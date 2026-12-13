// Filet de secours du robot de publication, lancé par la tâche Windows « Stratos Filet Publication » (toutes les 30 min, 8 h-23 h).
// Pourquoi (13/12/2026) : GitHub saute des passages programmés ; J10 et J12 sont partis à la main avec 1 h 40 et 3 h de retard.
// Le relais (publish.mjs + workflow) garde normalement un robot éveillé ; ce filet vérifie depuis le PC que c'est vrai :
//   1. un post programmé a plus de 15 min de retard  -> lance sa publication tout de suite (only_id) ;
//   2. des posts sont programmés mais aucun robot ne tourne ni n'attend -> relance le relais.
// N'envoie rien d'autre, ne touche pas à la file. Journal : scheduler/filet-local.log (non versionné).
import { execFileSync } from "node:child_process";
import fs from "node:fs";

const REPO = "romainlrx171-ui/stratos-media";
const LOG = new URL("./filet-local.log", import.meta.url);
const log = (m) => fs.appendFileSync(LOG, `${new Date().toISOString()} ${m}\n`);
const gh = (...a) => execFileSync("gh", a, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();

try {
  const raw = gh("api", `repos/${REPO}/contents/scheduler/queue.json?ref=main`, "-H", "Accept: application/vnd.github.raw");
  const posts = JSON.parse(raw).posts.filter((p) => p.status === "scheduled");
  const now = Date.now();
  const enRetard = posts
    .filter((p) => new Date(p.publishAt).getTime() < now - 15 * 60 * 1000)
    .sort((a, b) => new Date(a.publishAt) - new Date(b.publishAt));
  const actifs = JSON.parse(gh("run", "list", "-R", REPO, "-w", "publish-instagram.yml", "-L", "10", "--json", "status,databaseId"))
    .filter((r) => ["in_progress", "queued", "pending", "waiting", "requested"].includes(r.status));

  if (enRetard.length) {
    const p = enRetard[0];
    // Le relais publie tout seul dans les 10 min : au-delà de 30 min de retard, le robot en cours est bloqué.
    // Un lancement only_id attendrait derrière lui (même groupe de concurrence) : on l'arrête d'abord.
    if (new Date(p.publishAt).getTime() < now - 30 * 60 * 1000) {
      for (const r of actifs) { gh("run", "cancel", String(r.databaseId), "-R", REPO); log(`robot ${r.databaseId} bloqué : arrêté`); }
    }
    gh("workflow", "run", "publish-instagram.yml", "-R", REPO, "-f", `only_id=${p.id}`, "-f", "dry_run=0");
    log(`RETARD ${p.id} (prévu ${p.publishAt}) : publication lancée`);
  } else if (posts.length && !actifs.length) {
    gh("workflow", "run", "publish-instagram.yml", "-R", REPO);
    log(`aucun robot actif pour ${posts.length} post(s) programmé(s) : relais relancé`);
  } else {
    log(`ok : ${posts.length} programmé(s), ${actifs.length} robot(s) actif(s)`);
  }
} catch (e) {
  log(`ERREUR ${String(e.stderr || e.message).split("\n")[0]}`);
}
