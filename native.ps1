$ErrorActionPreference = 'Stop'
$requestText = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($env:AGY_FILE_MENU_REQUEST))
$request = ConvertFrom-Json -InputObject $requestText
$file = [string]$request.path
$textPayload = [string]$request.text
$urlPayload = [string]$request.url

function Get-DocumentText([string]$inputFile) {
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    $zip = [IO.Compression.ZipFile]::OpenRead($inputFile)
    try {
        $entry = $zip.GetEntry('word/document.xml')
        if (!$entry -or $entry.Length -gt 8388608) { throw 'document_size' }
        $stream = $entry.Open()
        try {
            $settings = [Xml.XmlReaderSettings]::new()
            $settings.DtdProcessing = [Xml.DtdProcessing]::Prohibit
            $settings.MaxCharactersInDocument = 8388608
            $reader = [Xml.XmlReader]::Create($stream, $settings)
            try {
                $doc = [Xml.XmlDocument]::new()
                $doc.Load($reader)
            } finally { $reader.Dispose() }
        } finally { $stream.Dispose() }
    } finally { $zip.Dispose() }
    $ns = [Xml.XmlNamespaceManager]::new($doc.NameTable)
    $ns.AddNamespace('w', $doc.DocumentElement.NamespaceURI)
    $lines = foreach ($paragraph in $doc.SelectNodes('//w:body//w:p', $ns)) {
        $pieces = foreach ($part in $paragraph.SelectNodes('.//w:t | .//w:tab | .//w:br | .//w:cr', $ns)) {
            switch ($part.LocalName) {
                't' { $part.InnerText }
                'tab' { [string][char]9 }
                default { [Environment]::NewLine }
            }
        }
        $pieces -join ''
    }
    $lines -join [Environment]::NewLine
}

function Get-PlainText([string]$inputFile) {
    if ((Get-Item -LiteralPath $inputFile).Length -gt 4194304) { throw 'text_size' }
    $strictUtf8 = [Text.UTF8Encoding]::new($false, $true)
    $reader = [IO.StreamReader]::new($inputFile, $strictUtf8, $true)
    try { $value = $reader.ReadToEnd() } finally { $reader.Dispose() }
    if ($value -match '[\x00-\x08\x0E-\x1F]') { throw 'binary_text' }
    $value
}

function Set-FileMenuClipboard([string]$value) {
    if ([string]::IsNullOrEmpty($value)) { throw 'empty_text' }
    Add-Type -AssemblyName PresentationCore
    for ($attempt = 1; $attempt -le 5; $attempt++) {
        try { [Windows.Clipboard]::SetText($value); return }
        catch [Runtime.InteropServices.COMException] {
            if ($attempt -eq 5) { throw }
            Start-Sleep -Milliseconds 75
        }
    }
}

$shellBindings = @'
using System;
using System.Runtime.InteropServices;
using System.Windows.Forms;
public sealed class FileMenuWindow : IWin32Window {
    public IntPtr Handle { get; private set; }
    public FileMenuWindow(IntPtr handle) { Handle = handle; }
}
public static class FileMenuShell {
    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    private struct OpenAsInfo {
        [MarshalAs(UnmanagedType.LPWStr)] public string File;
        public IntPtr Class;
        public int Flags;
    }
    [DllImport("shell32.dll", CharSet = CharSet.Unicode)]
    private static extern int SHOpenWithDialog(IntPtr owner, ref OpenAsInfo info);
    [DllImport("shell32.dll", CharSet = CharSet.Unicode)]
    private static extern int SHParseDisplayName(string path, IntPtr context, out IntPtr item, uint flags, out uint attributes);
    [DllImport("shell32.dll")]
    private static extern int SHOpenFolderAndSelectItems(IntPtr item, uint count, IntPtr children, uint flags);
    [DllImport("user32.dll")]
    public static extern IntPtr GetForegroundWindow();
    public static bool PickApplication(string path) {
        var info = new OpenAsInfo { File = path, Flags = 4 };
        int result = SHOpenWithDialog(GetForegroundWindow(), ref info);
        if ((uint)result == 0x800704C7) return false;
        Marshal.ThrowExceptionForHR(result);
        return true;
    }
    public static void Reveal(string path) {
        IntPtr item;
        uint attributes;
        Marshal.ThrowExceptionForHR(SHParseDisplayName(path, IntPtr.Zero, out item, 0, out attributes));
        try { Marshal.ThrowExceptionForHR(SHOpenFolderAndSelectItems(item, 0, IntPtr.Zero, 0)); }
        finally { Marshal.FreeCoTaskMem(item); }
    }
}
'@

try {
    switch ([string]$request.action) {
        { $_ -in 'open', 'openFolder' } {
            $info = [Diagnostics.ProcessStartInfo]::new($file)
            $info.UseShellExecute = $true
            $null = [Diagnostics.Process]::Start($info)
        }
        'openUrl' {
            if ($urlPayload -notmatch '^https?://') { throw 'invalid_action' }
            $info = [Diagnostics.ProcessStartInfo]::new($urlPayload)
            $info.UseShellExecute = $true
            $null = [Diagnostics.Process]::Start($info)
        }
        'reveal' {
            Add-Type -TypeDefinition $shellBindings -ReferencedAssemblies System.Windows.Forms
            [FileMenuShell]::Reveal($file)
        }
        'openWith' {
            Add-Type -TypeDefinition $shellBindings -ReferencedAssemblies System.Windows.Forms
            if (![FileMenuShell]::PickApplication($file)) { 'cancel'; exit 0 }
        }
        'copyText' { Set-FileMenuClipboard $textPayload }
        'copyPath' { Set-FileMenuClipboard $file }
        'copyContent' {
            if ([IO.Path]::GetExtension($file) -ieq '.docx') { $value = Get-DocumentText $file }
            else { $value = Get-PlainText $file }
            Set-FileMenuClipboard $value
        }
        'save' {
            Add-Type -AssemblyName System.Windows.Forms
            Add-Type -TypeDefinition $shellBindings -ReferencedAssemblies System.Windows.Forms
            $dialog = [Windows.Forms.SaveFileDialog]::new()
            $handle = [FileMenuShell]::GetForegroundWindow()
            try {
                $dialog.FileName = [IO.Path]::GetFileName($file)
                $dialog.InitialDirectory = [IO.Path]::GetDirectoryName($file)
                $dialog.DefaultExt = [IO.Path]::GetExtension($file).TrimStart('.')
                $dialog.Filter = 'All files (*.*)|*.*'
                $dialog.OverwritePrompt = $true
                $result = $dialog.ShowDialog([FileMenuWindow]::new($handle))
                if ($result -ne [Windows.Forms.DialogResult]::OK) { 'cancel'; exit 0 }
                if ($dialog.FileName -ieq $file) { throw 'same_file' }
                [IO.File]::Copy($file, $dialog.FileName, $true)
            } finally {
                $dialog.Dispose()
            }
        }
        default { throw 'invalid_action' }
    }
    'ok'
} catch {
    $code = $_.Exception.Message
    if ($code -cmatch '^[a-z_]+$') { [Console]::Error.WriteLine($code) }
    else { [Console]::Error.WriteLine('native_failed') }
    exit 1
}
