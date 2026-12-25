// ============================================================================
// lib/servizi.mjs — i link diretti ai pannelli dei servizi collegati a Jarvis
// ============================================================================
// Mostrati nella pagina di configurazione. Un link compare solo se l'indirizzo è noto e valido
// (http/https): sul server li imposta l'installazione (variabili FREELLM_DASHBOARD, HA_DASHBOARD,
// VOICESTUDIO_DASHBOARD in /etc/jarvis/jarvis.env oppure in deploy/compose/.env).
// ============================================================================

const valido = (v) => (/^https?:\/\/[^\s]+$/.test(String(v || "").trim()) ? String(v).trim() : "");

/**
 * @param {Record<string,string|undefined>} env  variabili d'ambiente
 * @param {Record<string,string|undefined>} segreti  contenuto di data/secrets.json
 * @param {string} pannelloGratis  indirizzo del pannello di FreeLLMAPI già deciso da cervello-gratis.mjs
 * @returns {{freellmapi:string, homeassistant:string, voicestudio:string}}  stringa vuota = non disponibile
 */
export function linkServizi(env = {}, segreti = {}, pannelloGratis = "") {
  const prendi = (nome) => valido(env[nome]) || valido(segreti[nome]);
  return {
    freellmapi: valido(pannelloGratis),
    homeassistant: prendi("HA_DASHBOARD"),
    voicestudio: prendi("VOICESTUDIO_DASHBOARD"),
  };
}
