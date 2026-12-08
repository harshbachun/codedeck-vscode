# CodeDeck

**Your VS Code workspace, extended to your tablet.**

CodeDeck turns your Android tablet into a touch-friendly companion for [Visual Studio Code](https://code.visualstudio.com/), giving you a more convenient way to interact with your code while working at your computer.

Instead of relying entirely on a traditional keyboard and mouse, CodeDeck brings essential coding controls, Python tools and a live view of your editor to a dedicated tablet interface.

Designed with the Samsung Galaxy Tab A9+ in mind, CodeDeck makes working with Python more accessible through a touch-first experience.

## What can you do with CodeDeck?

- **View your code:** See your active VS Code file directly on your tablet, with live updates as you work.
- **Build Python structures:** Create functions, conditional statements and loops using simple forms instead of writing every structure manually.
- **Edit with touch:** Move your cursor, insert code, change indentation, undo and redo edits using dedicated controls.
- **Run Python programs:** Execute your active Python file and interact with program input and output from your tablet.
- **Stay connected:** Pair your tablet with your computer and keep both interfaces synchronised.

## Designed for a tablet

CodeDeck features a dedicated interface designed around touch interaction, with accessible controls, a familiar coding environment and an adaptive layout.

It is built to complement VS Code rather than replace it. Your computer remains the main development environment, while your tablet provides an additional way to interact with your work.

## How it works

CodeDeck connects your tablet to a running VS Code session on your computer.

Your computer handles the actual code editing, file management and Python execution. Your tablet provides the interface for viewing, editing and interacting with your active program.

You can use the tablet through the Android application or access the dashboard from a web browser on your computer.

## Current development

CodeDeck is an evolving project, currently available as an early prototype.

The initial release focuses on Python programming and essential editing workflows. Its code-generation features are based on the introductory programming topics covered in the ICDT1201Y university module.

Some capabilities are not yet available, including multiple-file management, debugging and offline use.

## Requirements

- A Windows computer running Visual Studio Code.
- Python 3 and the VS Code Python extension.
- An Android tablet (designed primarily for the Samsung Galaxy Tab A9+).
- A network connection between your computer and tablet.

## Getting started

See the project documentation for setup and installation instructions.

- [Changelog](docs/CHANGELOG.md)
- [Android application](android/README.md)
- [Project documentation](Home.md)

## Security

CodeDeck uses device pairing to connect your tablet to VS Code.

Connections over a local network currently use HTTP rather than HTTPS. This means traffic is not encrypted. Use CodeDeck only on a trusted private network, never on public or university Wi-Fi.

## Project

**CodeDeck** is developed as an independent project exploring a more natural, touch-first way to interact with a desktop coding environment.

Built around VS Code and Python, with the goal of making coding workflows more accessible beyond the traditional desktop setup.
