const { HttpsProxyAgent } = require("https-proxy-agent");

async function getMyIP() {
  try {
    // Fetch the IP address in JSON format
    const response = await fetch("https://api.ipify.org?format=json");
    const data = await response.json();

    // This is the IP you will use for your proxy settings
    console.log("Your Public IP:", data.ip);
    const proxyUrl = `http://${data.ip}:8080`; // Replace with the IP you fetched
    const agent = new HttpsProxyAgent(proxyUrl);

    const resp = await fetch("https://example.com", { agent });
    const text = await resp.text();
    console.log(text, "=d", data.ip);
    return data.ip;
  } catch (error) {
    console.error("Error fetching IP:", error);
  }
}
getMyIP();