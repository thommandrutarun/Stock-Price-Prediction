import requests

url = "http://127.0.0.1:5501/api/auth/forgot-password"
payload = {"email": "40tarun02@gmail.com"}

try:
    print(f"Making POST request to {url}...")
    response = requests.post(url, json=payload, timeout=10)
    print(f"STATUS CODE: {response.status_code}")
    print(f"BODY: {response.text}")
except Exception as e:
    print(f"ERROR CONNECTING: {e}")
