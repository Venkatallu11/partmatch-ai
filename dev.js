import http from "node:http";
import { readFile } from "node:fs/promises";
import handler from "./api/search.js";
http
  .createServer(async (req, res) => {
    try {
      if (req.url === "/api/search") {
        let body = "";
        for await (const chunk of req) {
          body += chunk;
          if (body.length > 2000) throw Error();
        }
        req.body = JSON.parse(body || "{}");
        res.status = (n) => {
          res.statusCode = n;
          return res;
        };
        res.json = (data) => {
          res.setHeader("Content-Type", "application/json");
          res.end(JSON.stringify(data));
        };
        return await handler(req, res);
      }
      const path = req.url === "/" ? "/index.html" : req.url;
      if (!/^\/[a-z]+\.(css|js|html)$/.test(path)) throw Error();
      const bytes = await readFile("public" + path);
      res.setHeader(
        "Content-Type",
        { html: "text/html", css: "text/css", js: "text/javascript" }[
          path.split(".")[1]
        ],
      );
      res.end(bytes);
    } catch {
      res.writeHead(404).end();
    }
  })
  .listen(4123, "127.0.0.1");
