import {test} from "node:test";
import assert from "node:assert/strict";
import {HEADERS,professionalRow} from "./professional-recipe.mjs";
test("43 columns in workbook order",()=>{assert.equal(HEADERS.length,43);assert.equal(HEADERS[42],"System Key");assert.equal(new Set(HEADERS).size,43);});
test("missing required data blocks export",()=>assert.throws(()=>professionalRow({})));
test("export cannot assign IDs or publish",()=>{const fields=Object.fromEntries(HEADERS.map(k=>[k,"test"]));const row=professionalRow(fields);assert.equal(row.length,43);assert.equal(row[1],"");assert.equal(row[40],"Hayır");assert.equal(row[42],"");});
