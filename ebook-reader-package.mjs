// Pure reusable reader assembly from already rendered book pages, no PDF delivery.
import fs from "node:fs";
export function readerHtml(template,pages){
 if(!Array.isArray(pages)||!pages.length||pages.length>10000||pages.some(p=>typeof p!=="string"||!(/^(?:page-\d{3,6}\.webp|data:image\/webp;base64,[A-Za-z0-9+/=]+)$/.test(p))))throw Error("Invalid reader pages");
 if(template.split("__NILI_BOOK_DATA__").length!==2)throw Error("Invalid reader template");
 return template.replace("__NILI_BOOK_DATA__",JSON.stringify({pages}).replaceAll("<","\\u003c"));
}
