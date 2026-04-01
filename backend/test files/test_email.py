import os
import smtplib
from email.mime.text import MIMEText
from dotenv import load_dotenv

load_dotenv()

def test_email():
    mail_server = os.getenv("MAIL_SERVER", "smtp.gmail.com")
    mail_port = int(os.getenv("MAIL_PORT", "587"))
    mail_user = os.getenv("MAIL_USERNAME")
    mail_pass = os.getenv("MAIL_PASSWORD")

    print(f"Server: {mail_server}, Port: {mail_port}")
    print(f"User: {mail_user}")
    print(f"Pass: [{mail_pass}]")

    if not mail_user or not mail_pass:
        print("Missing credentials in .env")
        return

    to_email = "thommandrutarun2004@gmail.com"
    msg = MIMEText("This is a test password reset.")
    msg['Subject'] = 'Test Reset'
    msg['From'] = mail_user
    msg['To'] = to_email

    try:
        print("Connecting to SMTP server...")
        server = smtplib.SMTP(mail_server, mail_port, timeout=10)
        server.starttls()
        print("Logging in...")
        server.login(mail_user, mail_pass)
        print("Sending mail...")
        server.sendmail(mail_user, [to_email], msg.as_string())
        server.quit()
        print("EMAIL SENT SUCCESSFULLY!")
    except Exception as e:
        print(f"SMTP ERROR: {e}")

if __name__ == "__main__":
    test_email()
