// Controlla cosa manca per telefonare con Jarvis:  npm run telefono:diagnosi
import { diagnosi } from "./lib/telefono.mjs";
console.log("\nDiagnosi telefono di J.A.R.V.I.S.\n");
console.log(await diagnosi(process.env.JARVIS_PHONE || "auto"));
console.log("");
