// Conservative quality gate for public sample only. No translations, guessing, or catalogue updates.
const generic=/\b(?:base liquid|main ingredient|ice\/spices|combine ingredients|strain if needed|2 tbsp sweetener)\b/i;
const units=/\b(?:g|kg|mg|ml|l|oz|lb|lbs|cups?|tbsp|tsp|tablespoons?|teaspoons?|pieces?|cloves?|sprigs?|slices?|sheets?|pinch(?:es)?|handfuls?|drops?|bunch(?:es)?|heads?|stalks?|medium|small|large|thin|thick|drained|for serving|for cooking|for garnish|to taste|as needed|optional)\b/gi;
export function hasNamedIngredients(ingredients){
 if(!Array.isArray(ingredients)||ingredients.length<3)return false;
 return ingredients.every(line=>{
  if(typeof line!=="string"||generic.test(line))return false;
  const stripped=line.replace(units," ").replace(/\d|[¼½¾⅓⅔⅛]/g," ");
  return /\p{L}{2,}/u.test(stripped);
 });
}
export function sampleContentQuality(translation){
 return hasNamedIngredients(translation?.ingredients)&&Array.isArray(translation.steps)&&translation.steps.length>=3&&!translation.steps.some(s=>generic.test(s));
}
