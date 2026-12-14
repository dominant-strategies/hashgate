import http from "node:http";
import path from "node:path";

export function validateOriginSocket(socket) {
  if (typeof socket !== "string" || !path.posix.isAbsolute(socket) || /[:\u0000-\u0020\u007f]/.test(socket)) {
    throw new Error("The origin socket must be an absolute Unix socket path without spaces or colons");
  }
  return socket;
}

export function originSshArgs({ host, socket, port }) {
  if (typeof host !== "string" || !/^(?:[\w.-]+@)?(?:[a-zA-Z0-9][\w.-]*|\[[\da-fA-F:]+\])$/.test(host)) {
    throw new Error("Supply an SSH host or user@host with --ssh-host");
  }
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error("Invalid --origin-port");
  return [
    "-NTax", "-o", "ExitOnForwardFailure=yes", "-o", "StrictHostKeyChecking=yes",
    "-o", "ServerAliveInterval=15", "-o", "ServerAliveCountMax=3",
    "-R", validateOriginSocket(socket) + ":127.0.0.1:" + port, "--", host,
  ];
}

export function requestPrivateOrigin(socketPath, { pathname, method, headers, body, signal }) {
  return new Promise((resolve, reject) => {
    const req = http.request({ socketPath, path: pathname, method, headers, signal, agent: false }, resolve);
    req.once("error", reject);
    req.once("upgrade", (_response, socket) => {
      socket.destroy();
      reject(new Error("Private origin upgrades are unsupported"));
    });
    req.end(body);
  });
}
