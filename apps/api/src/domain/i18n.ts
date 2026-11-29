// French voice commands, rewritten into the English phrases the parser knows.
//
// Whisper is told which language to expect (the glasses' voice setting), so "ferme la
// moitié" arrives as text; this maps them word by word before parsing.
// Only trading words are mapped: everything else passes through unchanged.

/** Whole words, accents included ("\\b" treats "é" as a boundary in JavaScript). */
const word = (alternatives: string) => new RegExp(`(?<![\\p{L}\\d])(?:${alternatives})(?![\\p{L}\\d])`, 'gu')

/** [pattern, English]. Longest phrases first so "stop au point mort" wins over "stop". */
const FRENCH: [RegExp, string][] = [
  [
    word(
      'stop (?:au|a|à) (?:point mort|prix (?:d.)?entrée|prix (?:d.)?entree|(?:l.)?équilibre|(?:l.)?equilibre|break ?even)',
    ),
    'stop at breakeven',
  ],
  // Questions first: "solde" is a balance in "mon solde", but "close" in "solde ma position".
  [
    word("combien (?:j'ai|ai-je|il y a|est-ce que j'ai|reste-t-il)?(?: (?:sur|dans) mon compte)?"),
    'how much is in my account',
  ],
  [word('mon portefeuille|mes portefeuilles|portefeuilles?|mon wallet|mes wallets'), 'my wallet'],
  [word('(?:quel est |c.est quoi )?(?:mon|le) solde|mon compte'), 'my account balance'],
  [word('mes paris'), 'my bets'],
  [word('parie|parier|paries|pariez|pari|mise|miser|misez'), 'bet'],
  [word('cotes?|probabilités|probabilites|probabilité|probabilite|chances|pronostics?'), 'odds'],
  [word('oui'), 'yes'],
  [word('non'), 'no'],
  [word('quel est le prix|quel prix|prix|cours'), 'price'],
  [word('combien vaut|combien coûte|combien coute|combien fait'), 'what is the price'],
  [word('mes gains|mes pertes|mes bénéfices|mes benefices|gains?|pertes?|bénéfices?|benefices?'), 'pnl'],
  [word('mes positions|positions ouvertes'), 'positions'],
  [word('financement|taux de financement'), 'funding'],
  [word('frais'), 'fees'],
  [word('disponible|marge libre'), 'available'],
  [word('ça veut dire|ca veut dire|veut dire|signifie|explique-moi|explique moi|explique'), 'means'],
  [word('où est|ou est'), 'where is'],
  [word('quel est|quelle est|c.est quoi|qu.est-ce que|qu.est ce que'), 'what is'],
  [word('levier'), 'leverage'],
  [word('marge'), 'margin'],
  [word('mon|ma|mes'), 'my'],
  [
    word(
      '(?:supprime|supprimer|enlève|enleve|enlever|annule|annuler|retire|retirer) (?:le |les )?(?:stops?|objectifs?)',
    ),
    'remove stop',
  ],
  [word('prise de profit|objectif|cible'), 'target'],
  [word('stop (?:à|a)'), 'stop at'],
  [word('la moitié|la moitie|moitié|moitie|demi'), 'half'],
  [word('un quart|quart'), 'quarter'],
  [word('un tiers|tiers'), 'third'],
  [word('achète|achete|acheter|achat|achètes|prends|prendre'), 'long'],
  [word('vends|vendre|vente'), 'short'],
  [
    word('ferme|fermer|fermes|clôture|cloture|clôturer|cloturer|coupe|couper|solde|solder|sors|sortir'),
    'close',
  ],
  [word('partage|partager|partages|envoie la carte|publie|publier'), 'share'],
  [word('actualités|actualites|actualité|actualite|actus|actu|nouvelles|infos|informations'), 'news'],
  [word('éther|ether'), 'eth'],
  [word('dollars?'), 'dollars'],
  [word('sur|de|du|des|la|le|les|en|à|un|une|et'), ' '],
]

/** Rewrites French trading phrases into English; English text is returned unchanged. */
export function toEnglish(text: string): string {
  // Whisper writes ’ for '; "l'ethereum" and "d'eth" name the coin.
  let t = text
    .toLowerCase()
    .replace(/[’‘]/g, "'")
    .replace(/(?<![\p{L}])[ld]'(?=\p{L})/gu, '')
  const french =
    /[àâçéèêëîïôûùüÿœ]/.test(t) || FRENCH.slice(0, -1).some(([re]) => new RegExp(re.source, 'u').test(t))
  if (!french) return t.replace(/\s+/g, ' ').trim()
  // French thousands with a space: "3 300" → "3300".
  t = t.replace(/(\d)[ \u00a0\u202f](\d{3})(?!\d)/g, '$1$2')
  // French decimal comma: "0,1" → "0.1" (a 3-digit group stays a thousands separator: "3,300").
  t = t.replace(/(\d),(\d{1,2}|\d{4,})(?!\d)/g, '$1.$2')
  for (const [re, en] of FRENCH) t = t.replace(re, en)
  return t.replace(/\s+/g, ' ').trim()
}
