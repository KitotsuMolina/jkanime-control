package dev.kitotsu.jkanimecontrol;

import android.content.Context;
import org.json.JSONArray;
import org.json.JSONObject;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.Inet4Address;
import java.net.InetAddress;
import java.net.NetworkInterface;
import java.net.ServerSocket;
import java.net.Socket;
import java.nio.charset.StandardCharsets;
import java.util.Collections;
import java.util.concurrent.ConcurrentLinkedQueue;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

final class RelayServer {
    private final Context context;
    private final String token;
    private final ConcurrentLinkedQueue<JSONObject> commands = new ConcurrentLinkedQueue<>();
    private final ExecutorService workers = Executors.newFixedThreadPool(4);
    private volatile JSONObject state = new JSONObject();
    private volatile long lastSeen = 0;
    private volatile String pairNonce;
    private volatile long pairNonceExpires;
    private ServerSocket listener;
    private Thread acceptThread;

    RelayServer(Context context, String token) { this.context = context; this.token = token; }

    void start() throws Exception {
        listener = new ServerSocket(8765);
        acceptThread = new Thread(() -> {
            while (!listener.isClosed()) {
                try { Socket socket = listener.accept(); workers.execute(() -> handle(socket)); }
                catch (Exception ignored) { if (listener.isClosed()) break; }
            }
        }, "jk-relay");
        acceptThread.start();
    }

    void close() {
        try { if (listener != null) listener.close(); } catch (Exception ignored) {}
        workers.shutdownNow();
    }

    void setPairNonce(String nonce) {
        pairNonce = nonce;
        pairNonceExpires = System.currentTimeMillis() + 120000;
    }

    private void handle(Socket socket) {
        try (socket) {
            socket.setSoTimeout(5000);
            InputStream input = socket.getInputStream();
            String request = readLine(input);
            if (request == null) return;
            String[] first = request.split(" ");
            if (first.length < 2) { respond(socket, 400, "application/json", "{}"); return; }
            String method = first[0], path = first[1];
            int length = 0;
            String origin = null;
            String line;
            while ((line = readLine(input)) != null && !line.isEmpty()) {
                int colon = line.indexOf(':');
                if (colon > 0 && line.substring(0, colon).equalsIgnoreCase("Content-Length"))
                    length = Integer.parseInt(line.substring(colon + 1).trim());
                if (colon > 0 && line.substring(0, colon).equalsIgnoreCase("Origin"))
                    origin = line.substring(colon + 1).trim();
            }
            if (length < 0 || length > 524288) { respond(socket, 413, "application/json", "{}"); return; }
            byte[] body = new byte[length];
            for (int offset = 0; offset < length;) {
                int read = input.read(body, offset, length - offset);
                if (read < 0) return;
                offset += read;
            }
            boolean local = socket.getInetAddress().isLoopbackAddress();
            if (method.equals("OPTIONS") && (path.equals("/sync") || path.equals("/pair"))) {
                respond(socket, 204, "text/plain", "", true);
            } else if (method.equals("GET") && pairNonce != null &&
                path.equals("/discover?nonce=" + pairNonce) && System.currentTimeMillis() < pairNonceExpires) {
                JSONObject result = new JSONObject().put("address", localAddress()).put("token", token);
                respond(socket, 200, "application/json", result.toString());
            } else if (method.equals("GET") && path.equals("/logo.png") && local) {
                try (InputStream asset = context.getAssets().open("logo.png")) {
                    ByteArrayOutputStream bytes = new ByteArrayOutputStream();
                    byte[] buffer = new byte[8192]; int read;
                    while ((read = asset.read(buffer)) != -1) bytes.write(buffer, 0, read);
                    respondBytes(socket, 200, "image/png", bytes.toByteArray(), false);
                }
            } else if (method.equals("GET") && path.equals("/app") && local) {
                InputStream asset = context.getAssets().open("app.html");
                ByteArrayOutputStream bytes = new ByteArrayOutputStream();
                byte[] buffer = new byte[8192]; int read;
                while ((read = asset.read(buffer)) != -1) bytes.write(buffer, 0, read);
                asset.close();
                String html = bytes.toString("UTF-8").replace("{{ADDRESS}}", localAddress()).replace("{{TOKEN}}", token);
                respond(socket, 200, "text/html; charset=utf-8", html);
            } else if (method.equals("GET") && path.equals("/state") && local) {
                JSONObject result = new JSONObject();
                result.put("state", state); result.put("online", System.currentTimeMillis() - lastSeen < 12000);
                result.put("address", localAddress());
                respond(socket, 200, "application/json", result.toString());
            } else if (method.equals("POST") && path.equals("/command") && local &&
                (origin == null || origin.equals("http://127.0.0.1:8765"))) {
                JSONObject command = new JSONObject(new String(body, StandardCharsets.UTF_8));
                if (!command.has("type") || commands.size() >= 30) { respond(socket, 400, "application/json", "{}"); return; }
                commands.add(command);
                respond(socket, 200, "application/json", "{\"ok\":true}");
            } else if (method.equals("POST") && path.equals("/pair")) {
                JSONObject payload = new JSONObject(new String(body, StandardCharsets.UTF_8));
                if (!token.equals(payload.optString("token"))) { respond(socket, 401, "application/json", "{}", true); return; }
                respond(socket, 200, "application/json", "{\"ok\":true}", true);
            } else if (method.equals("POST") && path.equals("/sync")) {
                JSONObject payload = new JSONObject(new String(body, StandardCharsets.UTF_8));
                if (!token.equals(payload.optString("token"))) { respond(socket, 401, "application/json", "{}", true); return; }
                JSONObject incoming = payload.optJSONObject("state");
                if (incoming != null) state = incoming;
                lastSeen = System.currentTimeMillis();
                JSONArray pending = new JSONArray();
                JSONObject command;
                while (pending.length() < 10 && (command = commands.poll()) != null) pending.put(command);
                JSONObject result = new JSONObject().put("commands", pending);
                respond(socket, 200, "application/json", result.toString(), true);
            } else respond(socket, 404, "application/json", "{}");
        } catch (Exception ignored) { try { socket.close(); } catch (Exception ignoredAgain) {} }
    }

    private static String readLine(InputStream input) throws Exception {
        ByteArrayOutputStream bytes = new ByteArrayOutputStream();
        int c;
        while ((c = input.read()) != -1) {
            if (c == '\n') break;
            if (bytes.size() >= 8192) throw new Exception("Line too long");
            if (c != '\r') bytes.write(c);
        }
        return c == -1 && bytes.size() == 0 ? null : bytes.toString("UTF-8");
    }

    private static void respond(Socket socket, int status, String type, String body) throws Exception {
        respond(socket, status, type, body, false);
    }

    private static void respond(Socket socket, int status, String type, String body, boolean cors) throws Exception {
        respondBytes(socket, status, type, body.getBytes(StandardCharsets.UTF_8), cors);
    }

    private static void respondBytes(Socket socket, int status, String type, byte[] bytes, boolean cors) throws Exception {
        String head = "HTTP/1.1 " + status + " " + (status == 200 ? "OK" : "Error") + "\r\n" +
            "Content-Type: " + type + "\r\n" + "Content-Length: " + bytes.length + "\r\n" +
            (cors ? "Access-Control-Allow-Origin: *\r\nAccess-Control-Allow-Methods: POST, OPTIONS\r\nAccess-Control-Allow-Headers: Content-Type\r\n" : "") +
            "Cache-Control: no-store\r\n" +
            "Connection: close\r\n\r\n";
        OutputStream output = socket.getOutputStream();
        output.write(head.getBytes(StandardCharsets.UTF_8)); output.write(bytes); output.flush();
    }

    static String localAddress() {
        try {
            String fallback = null;
            for (NetworkInterface network : Collections.list(NetworkInterface.getNetworkInterfaces())) {
                if (!network.isUp() || network.isLoopback()) continue;
                for (InetAddress address : Collections.list(network.getInetAddresses())) {
                    if (address instanceof Inet4Address && address.isSiteLocalAddress()) {
                        String value = address.getHostAddress() + ":8765";
                        if (network.getName().startsWith("wlan") || network.getName().startsWith("wifi")) return value;
                        if (fallback == null) fallback = value;
                    }
                }
            }
            if (fallback != null) return fallback;
        } catch (Exception ignored) {}
        return "Sin IP Wi-Fi";
    }
}
