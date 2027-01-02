import re, subprocess, time, xml.etree.ElementTree as ET
def shell(*args):
    return subprocess.check_output(['adb','shell',*map(str,args)],text=True)
def find(label, tap=False):
    for _ in range(4):
        time.sleep(1)
        shell('uiautomator','dump','/sdcard/test.xml')
        root=ET.fromstring(shell('cat','/sdcard/test.xml'))
        labels=[]
        for node in root.iter('node'):
            labels.extend([node.get('text'),node.get('content-desc')])
            if label in labels[-2:] or (node.get('content-desc') or '').startswith(label+', '):
                x,y,r,b=map(int,re.findall(r'\d+',node.get('bounds')))
                print(label,x,y,r,b,flush=True)
                if tap: shell('input','tap',(x+r)//2,(y+b)//2)
                return
    raise AssertionError((label,labels))
find('Menu',True)
find('Files')
find('Search torrents',True)
find('Season ▾',True)
find('Season 2',True)
find('Whole season ▾',True)
find('Episode 3',True)
find('Season 2 · Episode 3')
find('Season 2 ▾',True)
find('Entire show',True)
find('Film, series or episode',True)
shell('input','text','LayoutTest')
find('Search',True)
find('25 results · tap for details')
find('Seeds ▾',True)
find('Smallest',True)
find('25 results · tap for details')
shell('uiautomator','dump','/sdcard/test.xml')
root=ET.fromstring(shell('cat','/sdcard/test.xml'))
matches=[node for node in root.iter('node') if '2160P' in node.get('text','') and 'seed' in node.get('text','')]
assert matches and '1 seed' in matches[0].get('text')
x,y,r,b=map(int,re.findall(r'\d+',matches[0].get('bounds')))
shell('input','tap',(x+r)//2,(y+b)//2)
find('Back to results',True)
find('Close',True)
find('Menu',True)
find('Discover',True)
find('Find a title',True)
find('Title')
find('Search')
shell('input','keyevent',4)
time.sleep(1)
shell('input','keyevent',4)
find('Settings',True)
find('Screen and HDR',True)
find('HDR playback')
for n in [1,0]:
    shell('wm','user-rotation','lock',n)
    time.sleep(2)
    find('HDR playback')
    for attempt in range(5):
        shell('uiautomator','dump','/sdcard/test.xml')
        root=ET.fromstring(shell('cat','/sdcard/test.xml'))
        x,y,r,b=map(int,re.findall(r'\d+',root.find('node').get('bounds')))
        if (r-x>b-y)==bool(n): break
        time.sleep(1)
    print("Rotation",n,r,b)
    assert (r-x>b-y)==bool(n),(r,b)
find('All settings',True)
find('General',True)
find('Continue where I stopped',True)
find('Seek step (seconds)',True)
find('Apply',True)
print('Phone navigation, rotation and touch settings passed')

shell('appops','set','app.penumbra.tv','MANAGE_EXTERNAL_STORAGE','allow')

shell('am','start','-W','-a','android.intent.action.VIEW','-d','file:///sdcard/Movies/Rotation.mp4','-t','video/mp4','-n','app.penumbra.tv/.MainActivity')
time.sleep(3)
for n in [0,1,0]:
    shell('wm','user-rotation','lock',n)
    time.sleep(2)
    activities=shell('dumpsys','activity','activities')
    assert any('resumedactivity' in line.lower() and 'PlayerActivity' in line for line in activities.splitlines()),activities[:600]
    for attempt in range(5):
        shell('uiautomator','dump','/sdcard/test.xml')
        root=ET.fromstring(shell('cat','/sdcard/test.xml'))
        x,y,r,b=map(int,re.findall(r'\d+',root.find('node').get('bounds')))
        if (r-x>b-y)==bool(n): break
        time.sleep(1)
    print("Rotation",n,r,b)
    assert (r-x>b-y)==bool(n),(r,b)
print('Player rotated in both directions')
