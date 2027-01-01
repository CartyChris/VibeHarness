const { TextEncoder, TextDecoder } = require("node:util");
const { ReadableStream } = require("node:stream/web");

global.TextEncoder = global.TextEncoder || TextEncoder;
global.TextDecoder = global.TextDecoder || TextDecoder;
global.ReadableStream = global.ReadableStream || ReadableStream;
if (!global.structuredClone) global.structuredClone = (v) => require("node:v8").deserialize(require("node:v8").serialize(v));
