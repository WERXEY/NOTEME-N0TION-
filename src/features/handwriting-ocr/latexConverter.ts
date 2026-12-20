/**
 * Convertisseur heuristique léger d'une expression manuscrite / OCR en LaTeX propre.
 */
export function convertTextToLatex(raw: string): string {
  let s = raw.trim();
  if (!s) return '';

  const replacements: Array<[RegExp, string]> = [
    [/\balpha\b/gi, '\\alpha'],
    [/\bbeta\b/gi, '\\beta'],
    [/\bgamma\b/gi, '\\gamma'],
    [/\bdelta\b/gi, '\\delta'],
    [/\blambda\b/gi, '\\lambda'],
    [/\bsigma\b/gi, '\\sigma'],
    [/\btheta\b/gi, '\\theta'],
    [/\bpi\b/gi, '\\pi'],
    [/\binfini\b|\binfinity\b|∞/gi, '\\infty'],
    [/∑|\bsum\b/gi, '\\sum'],
    [/∫|\bint\b/gi, '\\int'],
    [/≤|<=/g, '\\le '],
    [/≥|>=/g, '\\ge '],
    [/≠|!=/g, '\\ne '],
    [/→|->/g, '\\rightarrow '],
    [/⇒|=>/g, '\\Rightarrow '],
    [/×/g, '\\times '],
    [/÷/g, '\\div '],
    [/±|\+\/-/g, '\\pm '],
    [/√\s*\(([^)]+)\)/g, '\\sqrt{$1}'],
    [/\bsqrt\s*\(([^)]+)\)/gi, '\\sqrt{$1}'],
    [/√\s*([a-zA-Z0-9]+)/g, '\\sqrt{$1}'],
    [/\(([a-zA-Z0-9+\-*/\s]+)\)\s*\/\s*\(([a-zA-Z0-9+\-*/\s]+)\)/g, '\\frac{$1}{$2}'],
    [/\^(\([^)]+\))/g, '^{$1}'],
    [/\^([a-zA-Z0-9+-]{2,})/g, '^{$1}'],
    [/²/g, '^2'],
    [/³/g, '^3'],
  ];

  for (const [pattern, target] of replacements) {
    s = s.replace(pattern, target);
  }

  // Convertit les fractions simples (y compris \alpha/\beta) sans altérer les URLs ni les dates (DD/MM/YYYY).
  s = s.replace(
    /https?:\/\/\S+|\b\d{1,4}\s*\/\s*\d{1,2}\s*\/\s*\d{1,4}\b|(?<![/\w])(\\[a-zA-Z]+|[a-zA-Z0-9]+)\s*\/\s*(\\[a-zA-Z]+|[a-zA-Z0-9]+)(?![/\w])/g,
    (match, num?: string, den?: string) => {
      if (!num || !den) return match;
      return `\\frac{${num}}{${den}}`;
    }
  );

  return s.replace(/\s+/g, ' ').trim();
}
