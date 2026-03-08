import mysql.connector
import os
from dotenv import load_dotenv

load_dotenv()

def fix():
    try:
        conn = mysql.connector.connect(
            host=os.getenv("DB_HOST", "localhost"),
            user=os.getenv("DB_USER", "root"),
            password=os.getenv("DB_PASSWORD", "Tarun@2004"),
            database=os.getenv("DB_NAME", "stock_prediction")
        )
        cur = conn.cursor()
        
        cur.execute("SHOW COLUMNS FROM price_alerts")
        columns = [r[0] for r in cur.fetchall()]
        print(f"Current columns: {columns}")
        
        if 'condition_type' in columns:
            print("Renaming condition_type to condition...")
            cur.execute("ALTER TABLE price_alerts CHANGE COLUMN condition_type `condition` ENUM('ABOVE', 'BELOW') NOT NULL")
            conn.commit()
            print("Successfully altered table.")
        elif 'condition' in columns:
            print("Column 'condition' already exists.")
        else:
            print("Neither condition_type nor condition found!")
            
        cur.close()
        conn.close()
    except Exception as e:
        print(f"Error: {e}")

if __name__ == "__main__":
    fix()
