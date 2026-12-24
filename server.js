/**
 * Passenger entry point for the cPanel Node app (see README
 * "cPanel standalone deploy" for the exact deploy-tree layout).
 *
 * This file is the app's startup file. It only pins the listen
 * address/port and hands off to the Next.js standalone server, which
 * does the actual serving (including .next/static and public/, copied
 * into the standalone tree at packaging time).
 *
 * Layouts it understands:
 *   deploy:  <app-root>/server.js  +  <app-root>/standalone/server.js
 *   repo:    <repo>/server.js      +  <repo>/.next/standalone/server.js
 *            (after `npm run build` + copying .next/static and public/
 *            into .next/standalone — `node server.js` then smoke-tests
 *            exactly what Passenger will run)
 *
 * Passenger/CloudLinux supplies PORT; HOSTNAME defaults to 0.0.0.0 so
 * the app binds the interface LiteSpeed proxies to. Do not hard-code
 * a port here — cPanel assigns it per app.
 */
"use strict";
/* eslint-disable @typescript-eslint/no-require-imports -- Passenger
 * startup file: plain CommonJS so cPanel can run it as-is, no build. */

const fs = require("node:fs");
const path = require("node:path");

process.env.NODE_ENV = process.env.NODE_ENV || "production";
process.env.PORT = process.env.PORT || "3000";
process.env.HOSTNAME = process.env.HOSTNAME || "0.0.0.0";

const candidates = [
  path.join(__dirname, "standalone", "server.js"), // deploy layout
  path.join(__dirname, ".next", "standalone", "server.js"), // repo layout
];
const entry = candidates.find((p) => fs.existsSync(p));

if (!entry) {
  console.error(
    "VidBuilder: standalone server not found. Run `npm run build` and " +
      "package .next/standalone (with .next/static and public/ copied in) " +
      "next to this file — see README \"cPanel standalone deploy\".",
  );
  process.exit(1);
}

require(entry);
