import test from "node:test";
import assert from "node:assert/strict";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { transformWithOxc } from "vite";
import fs from "node:fs/promises";
import { pathToFileURL } from "node:url";
import path from "node:path";

test("assistant renders accessible chat controls and suggested questions", async () => {
    const source=path.resolve("src/AssistantPage.jsx");
    const transformed=await transformWithOxc(await fs.readFile(source,"utf8"),source,{jsx:{runtime:"automatic"}});
    // Resolve the real module imports for Node and omit stylesheet imports during SSR.
    const code=transformed.code.replace(/^import ["'][^"']+\.css["'];?$/gm,"")
      .replace(/from ["']([^"']+)["']/g,(_match,specifier)=>{
        const url=specifier.startsWith(".") ? pathToFileURL(path.resolve(path.dirname(source),specifier)+".js").href : import.meta.resolve(specifier);
        return `from "${url}"`;
      });
    const {default:AssistantPage}=await import(`data:text/javascript;base64,${Buffer.from(code).toString("base64")}`);
    const html=renderToStaticMarkup(React.createElement(AssistantPage));
    for(const expected of ["Library assistant","Your question","Ask assistant","New chat","Start time","End time","Conversation","Which seats are booked on floor 4?"])
      assert.ok(html.includes(expected),`Missing ${expected}`);
});
