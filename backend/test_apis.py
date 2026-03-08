import requests
import time

BASE_URL = "http://127.0.0.1:5000/api"
TEST_USER = {
    "name": "Test User",
    "email": "testuser_verify@example.com",
    "password": "password123",
    "phone": "9998887776",
    "dob": "1990-01-01",
    "profession": "Tester"
}

def run_tests():
    print("--- API VERIFICATION ---")
    
    # 1. Register
    print("Testing Registration...")
    res = requests.post(f"{BASE_URL}/auth/register", json=TEST_USER)
    if res.status_code in [201, 400]:
        print(f"Registration OK: {res.status_code}")
    else:
        print(f"Registration Failed: {res.status_code} - {res.text}")

    # 2. Login
    print("Testing Login...")
    res = requests.post(f"{BASE_URL}/auth/login", json={"email": TEST_USER["email"], "password": TEST_USER["password"]})
    if res.status_code == 200:
        token = res.json().get("access_token")
        print("Login OK, got token.")
    else:
        print(f"Login Failed: {res.status_code} - {res.text}")
        return

    headers = {"Authorization": f"Bearer {token}"}

    # 3. Test generic market APIs
    endpoints = [
        "/market/gainers-losers",
        "/market/unusual-volume",
        "/market/sector-heatmap",
        "/portfolio/analytics",
        "/stocks/AAPL/quote",
        "/stocks/AAPL/history?period=1mo",
        "/stocks/AAPL/news",
        "/user/morning-brief",
        "/stocks/AAPL/indicators", # Phase 5
        "/stocks/AAPL/fundamentals", # Phase 5
        "/stocks/AAPL/predict?days=5", # AI Prediction
        "/alerts" # Phase 5
    ]

    for ep in endpoints:
        print(f"Testing GET {ep}...")
        try:
            r = requests.get(f"{BASE_URL}{ep}", headers=headers, timeout=10)
            print(f"  -> Status: {r.status_code}")
            if r.status_code == 200:
                print(f"  -> Success: {str(r.json())[:100]}...")
            else:
                print(f"  -> Error: {r.text[:100]}")
        except Exception as e:
            print(f"  -> Exception: {e}")

    # 4. Phase 5 POST tests
    print("\n--- PHASE 5 POST TESTS ---")
    
    # Test AI Chat
    print("Testing AI Chat...")
    res = requests.post(f"{BASE_URL}/ai/chat", headers=headers, json={"query": "What is the trend for AAPL?"})
    print(f"  -> Status: {res.status_code}")
    if res.status_code == 200:
        print(f"  -> Response: {res.json().get('response')[:100]}...")

    # Test Create Alert
    print("Testing Create Alert...")
    alert_payload = {"symbol": "AAPL", "condition": "ABOVE", "target_price": 200.0}
    res = requests.post(f"{BASE_URL}/alerts", headers=headers, json=alert_payload)
    print(f"  -> Status: {res.status_code}")
    if res.status_code == 201:
        alert_id = res.json().get("alert_id")
        print(f"  -> Alert created with ID: {alert_id}")
        
        # Test Delete Alert
        print(f"Testing Delete Alert {alert_id}...")
        res = requests.delete(f"{BASE_URL}/alerts/{alert_id}", headers=headers)
        print(f"  -> Status: {res.status_code}")

    # 4. Error Handling: No market data (Invalid Symbol)
    invalid_symbol = "INVALID_XYZ_123"
    print(f"\n--- ERROR HANDLING VERIFICATION ---")
    print(f"Testing invalid stock symbol: {invalid_symbol}")
    endpoints_error = [
        f"/stocks/{invalid_symbol}/quote",
        f"/stocks/{invalid_symbol}/history?period=1mo",
    ]
    for ep in endpoints_error:
        print(f"Testing GET {ep}... expecting error handling")
        try:
            r = requests.get(f"{BASE_URL}{ep}", headers=headers, timeout=10)
            print(f"  -> Status: {r.status_code}")
            print(f"  -> Response: {r.text[:100]}")
        except Exception as e:
            print(f"  -> Exception: {e}")

if __name__ == "__main__":
    run_tests()
