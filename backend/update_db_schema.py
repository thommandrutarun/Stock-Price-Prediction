import mysql.connector
import os
from dotenv import load_dotenv

load_dotenv()

conn = mysql.connector.connect(
    host=os.getenv("DB_HOST", "localhost"),
    user=os.getenv("DB_USER", "root"),
    password=os.getenv("DB_PASSWORD", ""),
    database=os.getenv("DB_NAME", "stock_prediction")
)
cursor = conn.cursor()

try:
    # Add columns for reset token
    try:
        cursor.execute("ALTER TABLE users ADD COLUMN reset_token VARCHAR(255) DEFAULT NULL;")
    except mysql.connector.Error as err:
        if err.errno == 1060: # Dulicate column name
             print("reset_token already exists.")
        else: raise err

    try:
        cursor.execute("ALTER TABLE users ADD COLUMN reset_token_expiry DATETIME DEFAULT NULL;")
    except mysql.connector.Error as err:
        if err.errno == 1060:
             print("reset_token_expiry already exists.")
        else: raise err

    conn.commit()
    print("Columns added successfully.")
except Exception as e:
    print(f"Error altering table: {e}")
finally:
    cursor.close()
    conn.close()
