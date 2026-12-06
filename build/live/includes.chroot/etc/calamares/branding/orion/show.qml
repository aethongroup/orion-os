import QtQuick 2.0

Rectangle {
    id: root
    color: "#06070d"

    Image {
        id: mark
        source: "logo.png"
        width: 200; height: 200
        anchors.horizontalCenter: parent.horizontalCenter
        y: parent.height * 0.5 - 190
        fillMode: Image.PreserveAspectFit
    }

    Text {
        anchors.horizontalCenter: parent.horizontalCenter
        y: parent.height * 0.5 + 30
        text: "ORION OS Preview"
        color: "#ffffff"
        font.pixelSize: 34
        font.bold: true
        font.letterSpacing: 4
    }

    Text {
        anchors.horizontalCenter: parent.horizontalCenter
        y: parent.height * 0.5 + 82
        text: "AETHON Technology Group"
        color: "#9db8ff"
        font.pixelSize: 15
    }
}
