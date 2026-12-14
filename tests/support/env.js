const { TextEncoder, TextDecoder } = require("node:util");
const { ReadableStream } = require("node:stream/web");

global.TextEncoder = global.TextEncoder || TextEncoder;
global.TextDecoder = global.TextDecoder || TextDecoder;
global.ReadableStream = global.ReadableStream || ReadableStream;
