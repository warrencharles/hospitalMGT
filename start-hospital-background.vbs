Set fso = CreateObject("Scripting.FileSystemObject")
Set shell = CreateObject("WScript.Shell")
baseDir = fso.GetParentFolderName(WScript.ScriptFullName)

phpBin = ""
If fso.FileExists(baseDir & "\runtime\php\php.exe") Then
    phpBin = baseDir & "\runtime\php\php.exe"
ElseIf fso.FileExists("C:\xampp\php\php.exe") Then
    phpBin = "C:\xampp\php\php.exe"
ElseIf fso.FileExists("C:\xampp1\php\php.exe") Then
    phpBin = "C:\xampp1\php\php.exe"
Else
    phpBin = "php.exe"
End If

cmd = """" & phpBin & """ -S 0.0.0.0:8080 -t """ & baseDir & "\frontend\dist"" """ & baseDir & "\backend\router.php"""
shell.Run cmd, 0, False
