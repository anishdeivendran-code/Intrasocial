import subprocess

# Simulate user inputs
inputs = "Sakthi\nWhat is Generative AI?\nGive me three real-world applications.\nexit\n"

result = subprocess.run(
    ["python", "chatbot.py"],
    input=inputs,
    capture_output=True,
    text=True,
    cwd=r"c:\Users\D.D.Anish\OneDrive\Pictures\socialmedia"
)

print(result.stdout)
if result.stderr:
    print("STDERR:", result.stderr)