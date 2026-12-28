import { writeFileSync } from "node:fs";
import { getSiteConfig, buildHeadersContent } from "../lib/site-config.ts";

const config = getSiteConfig();
writeFileSync("out/_headers", buildHeadersContent(config.indexable));
