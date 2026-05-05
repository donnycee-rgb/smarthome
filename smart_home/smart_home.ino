#include <WiFi.h>
#include <ESP32Servo.h>
#include <DHT11.h>
#include <LiquidCrystal.h>

// WiFi credentials
const char* ssid = "Donnycee";
const char* password = "mnsrcira";

// Web server on port 80
WiFiServer server(80);

// DHT11 sensor
DHT11 dht11(19);

// LCD pin connections
const int rs = 13, en = 14, d4 = 26, d5 = 25, d6 = 33, d7 = 32;
LiquidCrystal lcd(rs, en, d4, d5, d6, d7);

// Relay, PIR, and servo pins
const int relay_fan = 18;
const int relay_bulb = 21;
const int PIR_sensor = 22;
const int servo_pin = 23;
Servo gateServo;
int servoAngle = 0;

// Track states
bool fanState = false;
bool bulbState = false;

// Temperature & humidity globals for status endpoint
int currentTemperature = 0;
int currentHumidity = 0;

// Team members
String team[] = {"1.O.G. Odhiambo", "2.Patrick Safari", "3.Mary Giovanni", "4.Charles Mwangi", "5.Erick Kamande", "6.Reinson Okoth"};
const int numMembers = 6;
bool teamDisplayed = false;

// ─── Forward declarations ────────────────────────────────────────────────────
void setServoAngle(int angle);
void displayTeamList();
void displayTemperature_Humidity();
void controlFanByTemperature();
void controlBulbByPIR();
void displayDeviceStatus();
void handleClient(WiFiClient& client, String& request);
void serveCORSHeaders(WiFiClient& client);
void serveStatusJSON(WiFiClient& client);
void serveNotFound(WiFiClient& client);

// ─── Setup ───────────────────────────────────────────────────────────────────
void setup() {
  Serial.begin(115200);

  // Initialize LCD
  lcd.begin(16, 2);
  lcd.print("WELCOME TO...");
  lcd.setCursor(0, 1);
  lcd.print(".SMART HOME LTD.");
  delay(7000);
  lcd.clear();

  // Display team list only once
  displayTeamList();
  lcd.clear();
  teamDisplayed = true;

  // Set relay pins as output
  pinMode(relay_fan, OUTPUT);
  pinMode(relay_bulb, OUTPUT);
  pinMode(PIR_sensor, INPUT);

  // Attach servo
  gateServo.attach(servo_pin);
  gateServo.write(0);
  servoAngle = 0;

  // Initialize relays (active low: HIGH = OFF)
  digitalWrite(relay_fan, HIGH);
  digitalWrite(relay_bulb, HIGH);
  delay(10000); // PIR warm-up

  // Connect to Wi-Fi
  WiFi.begin(ssid, password);
  Serial.print("Connecting to WiFi");
  while (WiFi.status() != WL_CONNECTED) {
    delay(500);
    Serial.print(".");
  }
  Serial.println();
  Serial.print("ESP32 IP Address: ");
  Serial.println(WiFi.localIP());

  server.begin();
}

// ─── Main Loop ───────────────────────────────────────────────────────────────
void loop() {
  WiFiClient client = server.available();
  if (client) {
    String request = client.readStringUntil('\r');
    client.flush();
    handleClient(client, request);
    delay(10);
    client.stop();
  }

  // Update LCD and run auto control
  displayTemperature_Humidity();
  delay(2000);
  controlFanByTemperature();
  controlBulbByPIR();
  displayDeviceStatus();
}

// ─── Request Router ──────────────────────────────────────────────────────────
void handleClient(WiFiClient& client, String& request) {

  // ── Preflight CORS (for browser fetch requests) ──
  if (request.indexOf("OPTIONS") != -1) {
    serveCORSHeaders(client);
    return;
  }

  // ── Manual overrides ──
  if (request.indexOf("/fan/on") != -1)      fanState = true;
  else if (request.indexOf("/fan/off") != -1) fanState = false;

  if (request.indexOf("/bulb/on") != -1)      bulbState = true;
  else if (request.indexOf("/bulb/off") != -1) bulbState = false;

  if (request.indexOf("/gate/open") != -1)      setServoAngle(90);
  else if (request.indexOf("/gate/close") != -1) setServoAngle(0);

  // Apply manual overrides to relays
  digitalWrite(relay_fan,  fanState  ? LOW : HIGH);
  digitalWrite(relay_bulb, bulbState ? LOW : HIGH);

  // Auto control if not manually overridden
  if (!fanState)  controlFanByTemperature();
  if (!bulbState) controlBulbByPIR();

  // ── Route: /status — JSON for the web UI ──
  if (request.indexOf("/status") != -1) {
    serveStatusJSON(client);
    return;
  }

  // ── Route: / — serve a minimal redirect page ──
  // The real UI is hosted separately. This just confirms the ESP32 is alive.
  client.println("HTTP/1.1 200 OK");
  client.println("Content-Type: text/html");
  client.println("Access-Control-Allow-Origin: *");
  client.println("Connection: close");
  client.println();
  client.println("<!DOCTYPE html><html><body style='font-family:sans-serif;text-align:center;padding:40px;'>");
  client.println("<h2>ESP32 Smart Home is Online ✅</h2>");
  client.println("<p>Open the Smart Home UI on your device to control the system.</p>");
  client.println("</body></html>");
}

// ─── /status JSON Endpoint ───────────────────────────────────────────────────
void serveStatusJSON(WiFiClient& client) {
  // Read latest sensor values
  int temperature = 0, humidity = 0;
  dht11.readTemperatureHumidity(temperature, humidity);
  currentTemperature = temperature;
  currentHumidity    = humidity;

  bool fanOn  = digitalRead(relay_fan)  == LOW;
  bool bulbOn = digitalRead(relay_bulb) == LOW;
  bool motion = digitalRead(PIR_sensor) == HIGH;

  String json = "{";
  json += "\"fan\":"         + String(fanOn  ? "true" : "false") + ",";
  json += "\"fanManual\":"   + String(fanState  ? "true" : "false") + ",";
  json += "\"bulb\":"        + String(bulbOn ? "true" : "false") + ",";
  json += "\"bulbManual\":"  + String(bulbState ? "true" : "false") + ",";
  json += "\"gate\":"        + String(servoAngle == 0 ? "\"closed\"" : "\"open\"") + ",";
  json += "\"temperature\":" + String(currentTemperature) + ",";
  json += "\"humidity\":"    + String(currentHumidity) + ",";
  json += "\"motion\":"      + String(motion ? "true" : "false");
  json += "}";

  client.println("HTTP/1.1 200 OK");
  client.println("Content-Type: application/json");
  client.println("Access-Control-Allow-Origin: *");   // Allow the separate UI to fetch this
  client.println("Connection: close");
  client.println();
  client.println(json);
}

// ─── CORS Preflight Response ─────────────────────────────────────────────────
void serveCORSHeaders(WiFiClient& client) {
  client.println("HTTP/1.1 204 No Content");
  client.println("Access-Control-Allow-Origin: *");
  client.println("Access-Control-Allow-Methods: GET, OPTIONS");
  client.println("Access-Control-Allow-Headers: Content-Type");
  client.println("Connection: close");
  client.println();
}

// ─── LCD Helpers ─────────────────────────────────────────────────────────────
void displayTeamList() {
  for (int i = 0; i < numMembers; i++) {
    lcd.setCursor(0, 0);
    lcd.print("Members:");
    lcd.setCursor(0, 1);
    lcd.print(team[i]);
    delay(2000);
    lcd.clear();
  }
}

void displayTemperature_Humidity() {
  int temperature = 0, humidity = 0;
  int result = dht11.readTemperatureHumidity(temperature, humidity);
  lcd.setCursor(0, 0);
  if (result == 0) {
    lcd.print("Temp: ");
    lcd.print(temperature);
    lcd.print("C");
    lcd.setCursor(0, 1);
    lcd.print("Hum: ");
    lcd.print(humidity);
    lcd.print(" %");
  } else {
    lcd.print("Sensor Error");
  }
}

void displayDeviceStatus() {
  bool fanOn  = digitalRead(relay_fan)  == LOW;
  bool bulbOn = digitalRead(relay_bulb) == LOW;
  lcd.clear();
  lcd.setCursor(0, 0);
  lcd.print("Fan: ");
  lcd.print(fanOn ? "ON " : "OFF");
  lcd.setCursor(0, 1);
  lcd.print("Bulb: ");
  lcd.print(bulbOn ? "ON " : "OFF");
  delay(2000);
  lcd.clear();
  lcd.setCursor(0, 0);
  lcd.print("Gate: ");
  lcd.print(servoAngle == 0 ? "CLOSED" : "OPEN  ");
  delay(2000);
}

// ─── Auto Control ────────────────────────────────────────────────────────────
void controlFanByTemperature() {
  int temperature = 0, humidity = 0;
  int result = dht11.readTemperatureHumidity(temperature, humidity);
  if (result == 0 && temperature > 26) {
    digitalWrite(relay_fan, LOW);
    setServoAngle(90);
  } else {
    digitalWrite(relay_fan, HIGH);
    setServoAngle(0);
  }
}

void controlBulbByPIR() {
  int motion = digitalRead(PIR_sensor);
  digitalWrite(relay_bulb, motion == HIGH ? LOW : HIGH);
}

// ─── Servo Helper ────────────────────────────────────────────────────────────
void setServoAngle(int angle) {
  gateServo.write(angle);
  servoAngle = angle;
  delay(500);
}
