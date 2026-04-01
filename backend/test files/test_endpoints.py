import requests

API_BASE = "http://localhost:5501/api"

def test_endpoint(path, name):
    try:
        url = f"{API_BASE}{path}"
        print(f"Testing {name} ({url})...")
        res = requests.get(url, timeout=10)
        if res.status_code == 200:
            print(f"✅ {name} SUCCESS: {res.status_code}")
            # print(res.json()) # Optional: print a snippet
        else:
            print(f"❌ {name} FAILED: {res.status_code}")
            print(res.text)
    except Exception as e:
        print(f"❌ {name} ERROR: {e}")

if __name__ == "__main__":
    # Note: /api/stocks/<symbol>/history might take time due to yfinance
    test_endpoint("/stocks/AAPL/history", "Stock History (AAPL)")
    test_endpoint("/market/ticker", "Market Ticker")
    test_endpoint("/reports/summary", "Reports Summary")
