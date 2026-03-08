import os
import requests
import json
from dotenv import load_dotenv

load_dotenv()
api_key = os.getenv("GEMINI_API_KEY")

url = f"https://generativelanguage.googleapis.com/v1beta/models?key={api_key}"

try:
    res = requests.get(url)
    data = res.json()
    with open("full_models.json", "w", encoding="utf-8") as f:
        json.dump(data, f, indent=2)
    print("Models saved to full_models.json")
except Exception as e:
    print(f"Error: {e}")
