import requests
import time

API_BASE = "http://localhost:5501/api"

def register_user(email):
    url = f"{API_BASE}/auth/register"
    payload = {
        "name": "Test User",
        "email": email,
        "password": "password123",
        "phone": str(int(time.time()))[-10:], # Randomish phone
        "dob": "1990-01-01",
        "profession": "Tester"
    }
    print(f"Registering user {email}...")
    res = requests.post(url, json=payload)
    print(f"Register status: {res.status_code}")
    try:
        print(f"Response: {res.json()}")
    except:
        print(f"Raw Response: {res.text}")
    return res.status_code

def login_user(email):
    url = f"{API_BASE}/auth/login"
    payload = {
        "email": email,
        "password": "password123"
    }
    print(f"Logging in with {email}...")
    res = requests.post(url, json=payload)
    print(f"Login status: {res.status_code}")
    try:
        data = res.json()
        print(f"Response: {data}")
        if res.status_code == 200:
            token = data.get("access_token")
            return token
    except:
        print(f"Raw Response: {res.text}")
    return None

if __name__ == "__main__":
    unique_email = f"test_{int(time.time())}@example.com"
    
    # Try register
    status = register_user(unique_email)
    if status == 201 or status == 400: # 400 might mean already exists if we use same email, but we use unique
        token = login_user(unique_email)
    
        if token:
            print(f"Token obtained!")
            # Test an authenticated endpoint
            headers = {"Authorization": f"Bearer {token}"}
            url = f"{API_BASE}/stocks/AAPL/history"
            print(f"Testing authenticated endpoint: {url}")
            res = requests.get(url, headers=headers)
            print(f"Auth history status: {res.status_code}")
            if res.status_code == 200:
                print("✅ Backend authenticated history search works!")
            else:
                print(f"❌ Auth history failed: {res.status_code}")
                try:
                    print(res.json())
                except:
                    print(res.text)
        else:
            print("❌ Could not obtain token after registration.")
    else:
        print("❌ Registration failed.")
