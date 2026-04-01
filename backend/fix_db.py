import mysql.connector
import os
from dotenv import load_dotenv

load_dotenv()

def fix_db():
    print("Connecting to database...")
    conn = mysql.connector.connect(
        host=os.getenv("DB_HOST", "localhost"),
        user=os.getenv("DB_USER", "root"),
        password=os.getenv("DB_PASSWORD", "Tarun@2004"),
        database=os.getenv("DB_NAME", "stock_prediction")
    )
    cursor = conn.cursor()
    
    commands = [
        """
        CREATE TABLE IF NOT EXISTS users (
            id INT AUTO_INCREMENT PRIMARY KEY,
            name VARCHAR(100) NOT NULL,
            email VARCHAR(100) NOT NULL UNIQUE,
            password VARCHAR(255) NOT NULL,
            phone VARCHAR(20) UNIQUE,
            dob DATE,
            profession VARCHAR(100),
            role VARCHAR(20) DEFAULT 'user',
            wallet_balance DECIMAL(15,2) DEFAULT 100000.00,
            reset_token VARCHAR(255) DEFAULT NULL,
            reset_token_expiry DATETIME DEFAULT NULL,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP
        );
        """,
        """
        CREATE TABLE IF NOT EXISTS user_stocks (
            id INT AUTO_INCREMENT PRIMARY KEY,
            user_id INT NOT NULL,
            symbol VARCHAR(10) NOT NULL,
            quantity INT NOT NULL,
            avg_price DECIMAL(15,2) NOT NULL,
            latest_price DECIMAL(15,2) NOT NULL,
            purchase_date DATE,
            FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        );
        """,
        """
        CREATE TABLE IF NOT EXISTS messages (
            id INT AUTO_INCREMENT PRIMARY KEY,
            name VARCHAR(100) NOT NULL,
            email VARCHAR(100) NOT NULL,
            subject VARCHAR(255),
            message TEXT NOT NULL,
            timestamp DATETIME DEFAULT CURRENT_TIMESTAMP
        );
        """,
        """
        CREATE TABLE IF NOT EXISTS price_alerts (
            id INT AUTO_INCREMENT PRIMARY KEY,
            user_id INT NOT NULL,
            symbol VARCHAR(10) NOT NULL,
            target_price DECIMAL(15,2) NOT NULL,
            `condition` ENUM('ABOVE', 'BELOW') NOT NULL,
            is_active BOOLEAN DEFAULT TRUE,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        );
        """,
        """
        CREATE TABLE IF NOT EXISTS notifications (
            id INT AUTO_INCREMENT PRIMARY KEY,
            user_id INT NOT NULL,
            message TEXT NOT NULL,
            is_read BOOLEAN DEFAULT FALSE,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        );
        """,
        """
        CREATE TABLE IF NOT EXISTS admin_logs (
            id INT AUTO_INCREMENT PRIMARY KEY,
            admin_email VARCHAR(100) NOT NULL,
            action VARCHAR(255) NOT NULL,
            target VARCHAR(255),
            timestamp DATETIME DEFAULT CURRENT_TIMESTAMP
        );
        """
    ]
    
    for cmd in commands:
        try:
            print(f"Executing: {cmd.strip().splitlines()[0]}...")
            cursor.execute(cmd)
        except Exception as e:
            print(f"Error executing command: {e}")
    
    conn.commit()
    cursor.close()
    conn.close()
    print("Database fix completed.")

if __name__ == "__main__":
    fix_db()
