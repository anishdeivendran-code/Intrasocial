"""
Python AI Chatbot
Replicates the VS Code Terminal output format from the reference screenshot.
Run with: python chatbot.py
"""

HEADER = "========================================"
TITLE = "PYTHON AI CHATBOT"


def print_header() -> None:
    """Print the chatbot header with dashed borders."""
    print(HEADER)
    print(TITLE)
    print(HEADER)


def get_user_name() -> str:
    """Prompt the user for their name and return it."""
    return input("Enter your name: ").strip()


def print_welcome(name: str) -> None:
    """Print welcome message and usage instructions."""
    print()
    print(f"Welcome {name}!")
    print("Ask me anything. Type 'exit' to quit.")


def get_user_input(name: str) -> str:
    """Prompt the user with their name prefix and return their input."""
    return input(f"\n{name}: ").strip()


def get_ai_response(user_input: str) -> str:
    """Return a hardcoded AI response based on the user's input."""
    text = user_input.strip().lower()

    if "what is generative ai" in text or "generative ai" in text:
        return (
            "Generative AI is a type of artificial\n"
            "intelligence that creates new content\n"
            "such as text, images, audio and code."
        )

    if "three real-world applications" in text or "real-world applications" in text:
        return (
            "1. AI chatbots\n"
            "2. Image generation\n"
            "3. Code generation"
        )

    # Default fallback response
    return "I'm not sure how to answer that. Try asking about Generative AI."


def print_ai_response(response: str) -> None:
    """Print the AI's response with the 'AI:' prefix."""
    print("\nAI:")
    print(response)


def main() -> None:
    """Run the chatbot loop."""
    print_header()

    name = get_user_name()
    print_welcome(name)

    while True:
        user_input = get_user_input(name)

        if user_input.lower() == "exit":
            break

        response = get_ai_response(user_input)
        print_ai_response(response)

    print()
    print("Thank you for using the chatbot!")


if __name__ == "__main__":
    main()